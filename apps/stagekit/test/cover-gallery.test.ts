import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, saveThemeSettings } from "../src/db/repo";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { themeClasses } from "./theme-classes";

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "image.bin");
const reserve = { kind: "link", id: "reserve", label: "予約する", url: "https://example.com/reserve" };
const photos = (...ids: string[]) => ({ kind: "gallery", id: "g", slides: ids.map((id) => ({ id })) });

let auth: Record<string, string> = {};

async function save(page: { cover?: { text: string; linkId?: string }; blocks?: unknown[] }, files: string[] = []) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks: [], sns: [], removeAvatar: false, ...page }));
  for (const id of files) form.set(`blockImage.${id}`, png());
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}
async function stored() {
  const row = await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>();
  const [profile, blocks] = JSON.parse(row!.sections);
  return { cover: profile?.cover, blocks: blocks?.blocks ?? [] };
}
const mediaKeys = async () => (await env.MEDIA.list()).objects.map((o) => o.key).sort();
const publicPage = async () => (await get("/")).text();
const coverOf = (html: string) => /<div class="sk-cover">.*?(?=<header|<p class="sk-ed-eyebrow)/s.exec(html)?.[0];

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("トップ写真", () => {
  it.each(themeClasses)("%s は写真、キャッチコピー、選んだリンクをプロフィールの前に出す", async (themeKey) => {
    await save({ cover: { text: " 心ほどける\n時間を ", linkId: "reserve" }, blocks: [reserve] }, ["cover"]);
    const studio = await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>();
    await saveThemeSettings(createDb(env.DB), studio!.id, { themeKey, settings: {} });
    await purgePublicPage(`${base}/`);
    const { cover } = await stored();
    const drawn = coverOf(await publicPage())!;
    expect(drawn).toContain(`src="/media/${cover.image.key}"`);
    expect(drawn).toContain("心ほどける\n時間を</p>");
    expect(drawn).toMatch(/<a [^>]*href="https:\/\/example.com\/reserve"[^>]*data-stat="link:reserve"/);
    expect((await get(`/media/${cover.image.key}`)).status).toBe(200);
  });

  it("差し替えと削除で古い画像を消し、触らない保存では残す", async () => {
    await save({ cover: { text: "" } }, ["cover"]);
    const first = await mediaKeys();
    await save({ cover: { text: "変更" } });
    expect(await mediaKeys()).toEqual(first);
    await save({ cover: { text: "変更" } }, ["cover"]);
    const second = await mediaKeys();
    expect(second).toHaveLength(1);
    expect(second).not.toEqual(first);
    await save({});
    expect(await mediaKeys()).toEqual([]);
    expect((await stored()).cover).toBeUndefined();
    expect(await publicPage()).not.toContain('class="sk-cover"');
  });

  it("削除したリンクをボタンに残さず、表示期間の外のリンクは出さない", async () => {
    await save({ cover: { text: "", linkId: "reserve" }, blocks: [{ ...reserve, showUntil: "2020-01-01T00:00" }] }, ["cover"]);
    expect((await stored()).cover.linkId).toBe("reserve");
    expect(await publicPage()).not.toContain("example.com/reserve");
    await save({ cover: { text: "", linkId: "reserve" } });
    expect((await stored()).cover).toEqual({ image: { key: expect.any(String) } });
  });

  it("写真のない保存と長すぎる文は、その欄にエラーを出す", async () => {
    expect(await (await save({ cover: { text: "" } })).text()).toMatch(/id="cover\.image-error"[^>]*>画像を選んでください/);
    expect(await (await save({ cover: { text: "あ".repeat(101) } }, ["cover"])).text()).toMatch(/id="cover\.text-error"[^>]*>キャッチコピーは 100 文字以内/);
    expect(await mediaKeys()).toEqual([]);
  });

  it("共有したときの画像は、アバターがなければトップ写真にする", async () => {
    await save({ cover: { text: "" } }, ["cover"]);
    expect(await publicPage()).toContain(`property="og:image" content="${base}/media/${(await mediaKeys())[0]}"`);
  });
});

describe("写真ギャラリー", () => {
  it.each(themeClasses)("%s は写真を順に縦長で出し、URL のある写真だけをリンクにする", async (themeKey, prefix) => {
    await save({ blocks: [{ ...photos("a", "b"), slides: [{ id: "a" }, { id: "b", url: "https://example.com/b" }] }] }, ["a", "b"]);
    const studio = await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>();
    await saveThemeSettings(createDb(env.DB), studio!.id, { themeKey, settings: {} });
    await purgePublicPage(`${base}/`);
    const html = await publicPage();
    expect(html).toContain(`class="sk-gallery ${prefix}-slides"`);
    const keys = (await stored()).blocks[0].slides.map((s: { image: { key: string } }) => s.image.key);
    const images = [...html.matchAll(/<img [^>]*>/g)].map(([tag]) => tag);
    expect(images.map((tag) => /src="([^"]*)"/.exec(tag)![1])).toEqual(keys.map((key: string) => `/media/${key}`));
    for (const tag of images) expect(tag).toMatch(/width="640" height="960"/);
    expect([...html.matchAll(/data-stat="([^"]*)"/g)].map(([, target]) => target)).toEqual(["link:b"]);
    expect(await (await get("/admin/stats", auth)).text()).toContain("写真 2（example.com/b）");
  });

  it("写真を外すとその画像だけを消し、21 枚は保存しない", async () => {
    await save({ blocks: [photos("a", "b")] }, ["a", "b"]);
    await save({ blocks: [photos("b")] });
    expect(await mediaKeys()).toEqual([(await stored()).blocks[0].slides[0].image.key]);
    const ids = Array.from({ length: 21 }, (_, i) => `p${i}`);
    expect(await (await save({ blocks: [photos(...ids)] }, ids)).text()).toContain("画像は 20 枚までです");
    expect(await mediaKeys()).toHaveLength(1);
  });
});
