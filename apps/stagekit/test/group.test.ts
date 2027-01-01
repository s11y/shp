import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { secondsUntilChange, shownSections } from "../src/domain/schedule";
import { Sections, linksOf, withoutBlock, type Block, type Section } from "../src/domain/section";
import { THEME_KEYS } from "../src/domain/theme";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { THEME_CLASSES } from "./theme-classes";
import { UA } from "./user-agents";

let auth: Record<string, string> = {};
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "image.bin");
const link = (id: string, more: object = {}) => ({ kind: "link" as const, id, label: `L-${id}`, url: `https://example.com/${id}`, ...more });
const group = (links: object[], more: object = {}) => ({ kind: "group" as const, id: "g", title: "ショップ", layout: "list" as const, links, ...more });

function send(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}
const save = (blocks: object[], fields: Record<string, string | File> = {}, cover?: object) =>
  send({ payload: JSON.stringify({ cover, displayName: "Hana", bio: "", blocks, sns: [], removeAvatar: false }), ...fields });
const remove = (block: string) => send({ remove: JSON.stringify({ block }) });
const publicPage = async (headers?: HeadersInit) => (await get("/", headers)).text();
const mediaKeys = async () => (await env.MEDIA.list()).objects.map((o) => o.key);
const storedBlocks = async (): Promise<Block[]> =>
  JSON.parse((await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>())!.sections).find((s: Section) => s.type === "blocks")?.blocks;

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("グループの表示", () => {
  it.each(THEME_KEYS)("%s のテーマで、題名とリンクがそのテーマの見出しとリンクとして出る", async (themeKey) => {
    await save([group([link("a"), link("b")])], { themeKey });
    const html = await publicPage();
    expect(html).toContain(`<h2 class="${THEME_CLASSES[themeKey]}-heading">ショップ</h2>`);
    expect(html.match(new RegExp(`<a class="${THEME_CLASSES[themeKey]}-link"`, "g"))).toHaveLength(2);
    expect(html).not.toContain("sk-group-grid");
  });

  it("2 列を選ぶと、2 列の枠に入る", async () => {
    await save([group([link("a")], { layout: "grid" })]);
    expect(await publicPage()).toMatch(/<div class="sk-group-grid"><a [^>]*href="https:\/\/example\.com\/a"/);
  });

  it("題名が空なら見出しを出さない", async () => {
    await save([group([link("a")], { title: "  " })]);
    expect(await publicPage()).not.toContain("<h2");
  });

  it("中のリンクでも、固定、トップ写真のボタン、UTM、外部ブラウザの設定が働く", async () => {
    await save([group([link("a", { pinned: true, openInBrowser: true })])], { "blockImage.cover": png() }, { text: "", linkId: "a" });
    await env.DB.prepare("UPDATE studios SET tracking = ?").bind(JSON.stringify({ utm: { source: "s", medium: "m" } })).run();
    const html = await publicPage({ "user-agent": UA.instagramIos });
    // The group, the bar at the bottom and the cover.
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*data-stat="link:a"/g)].map(([, href]) => href!);
    expect(hrefs).toHaveLength(3);
    for (const href of hrefs) expect(decodeURIComponent(href)).toMatch(/^(?!https:).*utm_source=s/);
  });
});

describe("グループの表示期間", () => {
  const sections = (block: object) => Sections.parse([{ type: "blocks", blocks: [block] }]);
  const shown = (block: object, now: string) => shownSections(sections(block), now).flatMap((s) => (s.type === "blocks" ? s.blocks : []));

  it("中のリンクの期間が効き、見えるリンクがなければ題名も出さない", () => {
    const block = group([link("a", { showUntil: "2027-01-02T00:00" }), link("b", { showUntil: "2027-01-03T00:00" })]);
    expect(shown(block, "2027-01-01T00:00")).toEqual([group([link("a"), link("b")])]);
    expect(shown(block, "2027-01-02T00:00")).toEqual([group([link("b")])]);
    expect(shown(block, "2027-01-03T00:00")).toEqual([]);
  });

  it("グループの期間が終わると、中のリンクも消える", () => {
    expect(shown(group([link("a")], { showUntil: "2027-01-02T00:00" }), "2027-01-02T00:00")).toEqual([]);
  });

  it("中のリンクが変わる時刻までしか、ページを取り置かない", () => {
    const now = Date.UTC(2027, 0, 1, 23, 59, 30);
    expect(secondsUntilChange(sections(group([link("a", { showUntil: "2027-01-02T00:00" })])), now, "UTC", 60)).toBe(30);
  });
});

describe("グループの保存", () => {
  it.each([
    ["空のグループ", [group([])], "blocks.0.links", null],
    ["長すぎる題名", [group([link("a")], { title: "あ".repeat(101) })], "blocks.0.title", "題名は 100 文字以内"],
    ["中のリンクの不正な URL", [link("x"), group([link("a"), link("b", { url: "javascript:alert(1)" })])], "blocks.1.links.1.url", "URL、電話番号、メールアドレス"],
    ["中のリンクの逆の期間", [group([link("a", { showFrom: "2027-01-02T00:00", showUntil: "2027-01-01T00:00" })])], "blocks.0.links.0.showUntil", "表示終了は表示開始より後"],
    ["中と外を合わせて 4 つ目の固定", [link("x", { pinned: true }), group([link("a", { pinned: true }), link("b", { pinned: true }), link("c", { pinned: true })])], null, "画面下に固定できるリンクは 3 つまで"],
  ])("%sは保存せず、その欄にエラーを出す", async (_name, blocks, field, message) => {
    const html = await (await save(blocks)).text();
    if (field && message) expect(html).toMatch(new RegExp(`id="${field.replaceAll(".", "\\.")}-error"[^>]*>${message}`));
    else expect(html).toContain(message ?? "リンクを追加してください");
    expect(await storedBlocks()).toBeUndefined();
  });

  it("グループの中にグループは入らない", async () => {
    await save([group([group([link("a")])])]);
    expect(await storedBlocks()).toBeUndefined();
  });

  it("画像付きのリンクを入れたり出したりしても、画像とクリック数が残る", async () => {
    const pictured = link("a", { image: { layout: "card" } });
    await save([pictured], { "blockImage.a": png() });
    const keys = await mediaKeys();
    await exports.default.fetch(`${base}/api/click`, { method: "POST", headers: { "user-agent": UA.safariIos }, body: "link:a" });
    await vi.waitFor(async () => expect((await env.DB.prepare("SELECT count FROM page_stats WHERE kind = 'click'").all()).results).toEqual([{ count: 1 }]));
    for (const blocks of [[group([pictured])], [pictured]]) {
      await save(blocks);
      expect(await mediaKeys()).toEqual(keys);
      expect(await publicPage()).toContain(keys[0]);
      expect(await (await get("/admin/stats.csv", auth)).text()).toContain("L-a");
    }
  });
});

describe("グループの削除", () => {
  it("グループを消すと、中のリンクは同じ場所に残る", async () => {
    await save([link("x"), group([link("a", { image: { layout: "thumb" } }), link("b")]), link("y")], { "blockImage.a": png() });
    await remove("g");
    expect((await storedBlocks()).map(({ id }) => id)).toEqual(["x", "a", "b", "y"]);
    expect(await mediaKeys()).toHaveLength(1);
    expect(await publicPage()).not.toContain("ショップ");
  });

  it("中のリンクを 1 つ消し、最後の 1 つを消すとグループも公開ページから消える", async () => {
    await save([group([link("a"), link("b")]), link("y")]);
    expect((await remove("a")).status).toBe(200);
    expect(await publicPage()).not.toContain("L-a");
    expect((await remove("b")).status).toBe(200);
    expect((await storedBlocks()).map(({ id }) => id)).toEqual(["y"]);
  });

  it("グループを消しても、中のリンクが見える時刻は変わらない", () => {
    const times = ["2026", "2027", "2028", "2029"].map((year) => `${year}-01-01T00:00`);
    const periods = [undefined, ...times].flatMap((showFrom) =>
      [undefined, ...times].filter((showUntil) => !showFrom || !showUntil || showFrom < showUntil).map((showUntil) => ({ showFrom, showUntil })),
    );
    const shownIds = (blocks: Block[], now: string) => linksOf(shownSections([{ type: "blocks", blocks }], now).flatMap((s) => (s.type === "blocks" ? s.blocks : []))).map(({ id }) => id);
    for (const outer of periods)
      for (const inner of periods) {
        const before = [group([link("a", inner)], outer) as Block];
        const after = withoutBlock(before, "g");
        expect(Sections.safeParse([{ type: "blocks", blocks: after }]).success).toBe(true);
        for (const now of ["2025-06-01T00:00", ...times]) expect(shownIds(after, now), JSON.stringify({ outer, inner, now })).toEqual(shownIds(before, now));
      }
  });
});
