import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, saveThemeSettings } from "../src/db/repo";
import { Block } from "../src/domain/section";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { UA } from "./user-agents";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const png = () => new File([PNG], "image.bin", { type: "application/octet-stream" });
const SLIDE_KEY = /^blocks\/[0-9a-f-]{36}\.png$/;

let auth: Record<string, string> = {};

type Slide = { id: string; url?: string; openInBrowser?: boolean; image?: { key: string } };
type Slides = { kind: "slides"; id: string; slides: Slide[] };
type Link = { kind: "link"; id: string; label: string; url: string };

const slides = (id: string, ...items: Slide[]): Slides => ({ kind: "slides", id, slides: items });
const linked = (id: string): Slide => ({ id, url: `https://example.com/${id}` });

// The editor's form: the payload lists the slides without their images, and a file field per slide id carries new ones.
async function save(blocks: (Slides | Link)[], files: (string | [string, File])[] = []) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks, sns: [], removeAvatar: false }));
  for (const entry of files) {
    const [id, file] = typeof entry === "string" ? [entry, png()] : entry;
    form.set(`blockImage.${id}`, file);
  }
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}

async function storedBlocks() {
  const row = await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>();
  return (JSON.parse(row!.sections) as { type: string; blocks?: Slides[] }[]).find((s) => s.type === "blocks")?.blocks ?? [];
}
const storedSlides = async () => (await storedBlocks()).flatMap((b) => b.slides);
const keysById = async () => Object.fromEntries((await storedSlides()).map((s) => [s.id, s.image!.key]));
const mediaKeys = async () => (await env.MEDIA.list()).objects.map((o) => o.key).sort();
const sorted = (keys: Record<string, string>) => Object.values(keys).sort();
const publicPage = async (headers: HeadersInit = {}) => (await get("/", headers)).text();
const studioId = async () => (await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>())!.id;

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("画像スライドのスキーマ", () => {
  const image = { key: "blocks/00000000-0000-0000-0000-000000000000.png" };
  const block = (items: unknown[]) => ({ kind: "slides", id: "s", slides: items });
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `s${i}`, image }));

  it("1 枚から 10 枚まで、URL はあってもなくてもよい", () => {
    for (const items of [many(1), many(10), [{ id: "a", image, url: "https://example.com", openInBrowser: true }]]) {
      expect(Block.safeParse(block(items)).success).toBe(true);
    }
  });

  it.each([
    ["0 枚", []],
    ["11 枚", many(11)],
    ["画像のないスライド", [{ id: "a" }]],
    ["ブロック画像でないキー", [{ id: "a", image: { key: "avatars/00000000-0000-0000-0000-000000000000.png" } }]],
    ["javascript: の URL", [{ id: "a", image, url: "javascript:alert(1)" }]],
    ["空文字の URL", [{ id: "a", image, url: "" }]],
  ])("%s は受け付けない", (_name, items) => {
    expect(Block.safeParse(block(items)).success).toBe(false);
  });
});

describe("画像スライドの保存", () => {
  it("複数のアップロードをそれぞれのスライドに付け、並び順を保ち、空の URL は持たない", async () => {
    const res = await save(
      [slides("gallery", { id: "a", url: "  https://example.com/a  ", openInBrowser: true }, { id: "b", url: "   ", openInBrowser: true }, { id: "c" })],
      ["a", "b", "c"],
    );
    expect(res.status).toBe(200);
    const stored = await storedSlides();
    const key = { key: expect.stringMatching(SLIDE_KEY) };
    expect(stored).toStrictEqual([{ id: "a", url: "https://example.com/a", openInBrowser: true, image: key }, { id: "b", image: key }, { id: "c", image: key }]);
    expect(await mediaKeys()).toEqual(stored.map((s) => s.image!.key).sort());
    expect((await get(`/media/${stored[0]!.image!.key}`)).status).toBe(200);
    // The editor reads back what it saved.
    const admin = await (await get("/admin", auth)).text();
    expect(admin).toContain("3 枚");
    expect(admin).not.toContain("未保存の変更があります");
  });

  it("並べ替えでは画像がスライドに付いて動き、差し替えたスライドの古い画像だけを消す", async () => {
    await save([slides("g", { id: "a" }, { id: "b" }, { id: "c" })], ["a", "b", "c"]);
    const before = await keysById();

    await save([slides("g", { id: "c" }, { id: "a" }, { id: "b" })]);
    expect((await storedSlides()).map((s) => [s.id, s.image!.key])).toEqual([["c", before.c], ["a", before.a], ["b", before.b]]);
    expect(await mediaKeys()).toEqual(sorted(before));

    await publicPage();
    await save([slides("g", { id: "c" }, { id: "a" }, { id: "b" })], ["a"]);
    const after = await keysById();
    expect(after.a).not.toBe(before.a);
    expect([after.b, after.c]).toEqual([before.b, before.c]);
    expect(await mediaKeys()).toEqual(sorted(after));
    expect(await publicPage()).not.toContain(before.a);
  });

  it("スライドを削除するとその画像を、ブロックを削除すると全部の画像を消す", async () => {
    await save([slides("g", { id: "a" }, { id: "b" }), slides("h", { id: "c" })], ["a", "b", "c"]);
    const before = await keysById();

    await save([slides("g", { id: "b" }), slides("h", { id: "c" })]);
    expect(await mediaKeys()).toEqual([before.b!, before.c!].sort());

    await save([slides("h", { id: "c" })]);
    expect(await mediaKeys()).toEqual([before.c]);
    await save([]);
    expect(await mediaKeys()).toEqual([]);
  });

  it("画像のないブロックと 11 枚は保存せず、そのブロックにエラーを出す", async () => {
    const empty = await (await save([slides("g")])).text();
    expect(empty).toContain("画像を追加してください");

    const ids = Array.from({ length: 11 }, (_, i) => `s${i}`);
    const tooMany = await (await save([slides("g", ...ids.map((id) => ({ id })))], ids)).text();
    expect(tooMany).toContain("画像は 10 枚までです");
    expect(await mediaKeys()).toEqual([]);
    expect(await storedBlocks()).toEqual([]);
  });

  it("ファイルもキーもないスライドは黙って落とさず、そのスライドにエラーを出す。キーはクライアントから受け取らない", async () => {
    await save([slides("g", { id: "a" })], ["a"]);
    const keys = await mediaKeys();
    const html = await (await save([slides("g", { id: "a" }, { id: "b", image: { key: keys[0]! } })])).text();
    expect(html).toMatch(/id="blocks\.0\.slides\.1\.image-error"[^>]*>画像を選んでください/);
    expect((await storedSlides()).map((s) => s.id)).toEqual(["a"]);
  });

  it("不正な URL と画像以外のファイルは、そのスライドの欄にエラーを出し、何もアップロードしない", async () => {
    const html = await (
      await save(
        [{ kind: "link", id: "l", label: "ブログ", url: "https://example.com" }, slides("g", { id: "a", url: "example.com" }, { id: "b" })],
        ["a", ["b", new File(["<svg/>"], "b.png", { type: "image/png" })]],
      )
    ).text();
    expect(html).toMatch(/id="blocks\.1\.slides\.0\.url-error"[^>]*>URL の形式で入力してください/);
    expect(html).toMatch(/id="blocks\.1\.slides\.1\.image-error"[^>]*>PNG・JPEG・WebP・GIF の画像を選んでください/);
    expect(await mediaKeys()).toEqual([]);
    expect(await storedBlocks()).toEqual([]);
  });

  it("DB への保存に失敗したら、アップロードした画像を全部消し、保存済みの画像は残す", async () => {
    await save([slides("g", { id: "a" })], ["a"]);
    const keys = await mediaKeys();
    await env.DB.exec("CREATE TRIGGER fail_save BEFORE UPDATE ON pages BEGIN SELECT RAISE(ABORT, 'no'); END");
    try {
      const res = await save([slides("g", { id: "a" }, { id: "b" }, { id: "c" })], ["a", "b", "c"]);
      expect(res.status).toBe(500);
    } finally {
      await env.DB.exec("DROP TRIGGER fail_save");
    }
    expect(await mediaKeys()).toEqual(keys);
  });
});

describe("画像スライドの公開ページ", () => {
  const anchors = (html: string) => [...html.matchAll(/<a [^>]*data-stat="([^"]*)"[^>]*>/g)].map(([tag, target]) => [target, tag.match(/ href="([^"]*)"/)![1]!.replaceAll("&amp;", "&")]);
  const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

  it.each([
    ["soft", "sk-soft"],
    ["editorial", "sk-ed"],
    ["pop", "sk-pop"],
  ] as const)("%s は順に描画し、URL のあるスライドだけをクリック計測付きのリンクにする", async (themeKey, prefix) => {
    await save([slides("g", linked("a"), { id: "b" }, linked("c"))], ["a", "b", "c"]);
    await saveThemeSettings(createDb(env.DB), await studioId(), { themeKey, settings: {} });
    await purgePublicPage(`${base}/`);
    const keys = await keysById();
    const html = await publicPage();

    expect(html).toContain(`class="sk-slides ${prefix}-slides"`);
    const images = [...html.matchAll(/<img [^>]*>/g)].map(([tag]) => tag);
    expect(images.map((img) => [attribute(img, "src"), attribute(img, "alt")])).toEqual(["a", "b", "c"].map((id, i) => [`/media/${keys[id]}`, `スライド ${i + 1}`]));
    for (const img of images) expect([attribute(img, "width"), attribute(img, "height")]).toEqual(["640", "640"]);
    expect(images.map((img) => attribute(img, "loading"))).toEqual([undefined, "lazy", "lazy"]);
    expect(anchors(html)).toEqual([
      ["link:a", "https://example.com/a"],
      ["link:c", "https://example.com/c"],
    ]);
    // Only the script's ready mark may hide the scrollbar.
    expect(html).not.toContain("data-ready");
  });

  it("アプリ内ブラウザでは、指定したスライドの URL だけを外部で開く形にする", async () => {
    await save([slides("g", { ...linked("a"), openInBrowser: true }, linked("b"), { id: "c" })], ["a", "b", "c"]);
    expect(anchors(await publicPage({ "user-agent": UA.lineIos }))).toEqual([
      ["link:a", "https://example.com/a?openExternalBrowser=1"],
      ["link:b", "https://example.com/b"],
    ]);
    const normal = await publicPage({ "user-agent": UA.safariIos });
    expect(anchors(normal)[0]).toEqual(["link:a", "https://example.com/a"]);
    expect(normal).not.toContain("openInBrowser");
  });

  it("リンク付きスライドのクリックを数え、アクセス画面に位置と行き先で出す", async () => {
    await save([slides("g", { id: "a", url: "https://example.com/shop/" }, { id: "b" }, linked("c"))], ["a", "b", "c"]);
    const click = (target: string) =>
      exports.default.fetch(`${base}/api/click`, { method: "POST", headers: { "user-agent": UA.chromeDesktop }, body: target });
    const total = async () => (await env.DB.prepare("SELECT coalesce(sum(count), 0) AS n FROM page_stats WHERE kind = 'click'").first<{ n: number }>())!.n;
    expect((await click("link:a")).status).toBe(204);
    await click("link:a");
    await click("link:c");
    await vi.waitFor(async () => expect(await total()).toBe(3));

    const rows = async () =>
      [...(await (await get("/admin/stats", auth)).text()).matchAll(/<th scope="row"[^>]*>([^<]*)<\/th><td[^>]*>([^<]*)<\/td>/g)].map(([, label, value]) => [label, value]);
    expect(await rows()).toEqual([
      ["スライド 1（example.com/shop）", "2"],
      ["スライド 3（example.com/c）", "1"],
    ]);

    // Removed from the page, its clicks join the removed links.
    await save([slides("g", { id: "c", url: "https://example.com/c" })]);
    expect(await rows()).toEqual([
      ["スライド 1（example.com/c）", "1"],
      ["削除したリンク", "2"],
    ]);
  });
});
