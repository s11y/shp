import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, saveThemeSettings } from "../src/db/repo";
import { base, get, identityHeaders, resetDb } from "./helpers";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const png = () => new File([PNG], "image.bin", { type: "application/octet-stream" });

let auth: Record<string, string> = {};

type Layout = "thumb" | "card";
type Link = { kind: "link"; id: string; label: string; url: string; image?: { layout: Layout; key?: string } };

const link = (id: string, layout?: Layout): Link => ({
  kind: "link",
  id,
  label: `L-${id}`,
  url: `https://example.com/${id}`,
  ...(layout ? { image: { layout } } : {}),
});

// The editor's form: the payload says which blocks have an image, and a file field per id carries new ones.
async function save(blocks: Link[], files: Record<string, File> = {}, avatar?: File) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks, sns: [], removeAvatar: false }));
  if (avatar) form.set("avatar", avatar);
  for (const [id, file] of Object.entries(files)) form.set(`blockImage.${id}`, file);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}

type Stored = { id: string; image?: { key: string; layout: Layout } };

async function storedImages() {
  const row = await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>();
  const content = (JSON.parse(row!.sections) as { type: string; blocks?: Stored[] }[]).find((s) => s.type === "blocks");
  return Object.fromEntries((content?.blocks ?? []).map((b) => [b.id, b.image]));
}

const mediaKeys = async () => (await env.MEDIA.list()).objects.map((o) => o.key).sort();
const publicPage = async () => (await get("/")).text();
const BLOCK_KEY = /^blocks\/[0-9a-f-]{36}\.png$/;

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("画像付きボタンの保存", () => {
  it("アップロードした画像は blocks/ に置かれ、そのブロックに付き、/media から配信する", async () => {
    await save([link("a", "thumb"), link("b", "card"), link("c")], { a: png(), b: png() });
    const images = await storedImages();
    expect(images.a).toEqual({ key: expect.stringMatching(BLOCK_KEY), layout: "thumb" });
    expect(images.b).toEqual({ key: expect.stringMatching(BLOCK_KEY), layout: "card" });
    expect(images.c).toBeUndefined();
    expect(await mediaKeys()).toEqual([images.a!.key, images.b!.key].sort());
    const media = await get(`/media/${images.a!.key}`);
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/png");
    expect(media.headers.get("cache-control")).toContain("immutable");
  });

  it("ファイルを送らなければ画像を残し、レイアウトだけ変えられる", async () => {
    await save([link("a", "thumb")], { a: png() });
    const { key } = (await storedImages()).a!;
    await save([link("a", "card")]);
    expect((await storedImages()).a).toEqual({ key, layout: "card" });
    expect(await mediaKeys()).toEqual([key]);
  });

  it("キーはクライアントから受け取らない", async () => {
    await save([link("a", "thumb")], { a: png() });
    const { key } = (await storedImages()).a!;
    const forged = "blocks/00000000-0000-0000-0000-000000000000.png";
    await save([
      { ...link("a"), image: { layout: "thumb", key: forged } },
      { ...link("b"), image: { layout: "thumb", key } },
    ]);
    const images = await storedImages();
    expect(images.a!.key).toBe(key);
    expect(images.b).toBeUndefined();
  });

  it("差し替えると古い画像を消す", async () => {
    await save([link("a", "thumb")], { a: png() });
    const { key: first } = (await storedImages()).a!;
    await publicPage();
    await save([link("a", "thumb")], { a: png() });
    const { key: second } = (await storedImages()).a!;
    expect(second).not.toBe(first);
    expect(await mediaKeys()).toEqual([second]);
    expect(await publicPage()).not.toContain(first);
  });

  it("画像を外すと消え、ほかのブロックの画像とアバターは残る", async () => {
    await save([link("a", "thumb"), link("b", "card")], { a: png(), b: png() }, png());
    const images = await storedImages();
    const avatar = (await mediaKeys()).find((k) => k.startsWith("avatars/"))!;
    await save([link("a"), link("b", "card")]);
    expect((await storedImages()).a).toBeUndefined();
    expect(await mediaKeys()).toEqual([avatar, images.b!.key].sort());
    expect((await get(`/media/${images.a!.key}`)).status).toBe(404);
  });

  it("ブロックを削除すると、その画像も消す", async () => {
    await save([link("a", "thumb"), link("b", "card")], { a: png(), b: png() });
    const { b } = await storedImages();
    await save([link("b", "card")]);
    expect(await mediaKeys()).toEqual([b!.key]);
    await save([]);
    expect(await mediaKeys()).toEqual([]);
  });

  it("画像以外と 5MB 超は、そのブロックの画像欄にエラーを出し、何も保存も削除もしない", async () => {
    await save([link("a", "thumb")], { a: png() });
    const keys = await mediaKeys();
    const images = await storedImages();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    const res = await save([link("a", "card"), link("b", "thumb"), link("c", "card")], {
      a: png(),
      b: new File(["<svg/>"], "b.png", { type: "image/png" }),
      c: new File([big], "c.png", { type: "image/png" }),
    });
    const html = await res.text();
    expect(html).toMatch(/id="blocks\.1\.image-error"[^>]*>PNG・JPEG・WebP・GIF の画像を選んでください/);
    expect(html).toMatch(/id="blocks\.2\.image-error"[^>]*>画像は 5MB 以下にしてください/);
    expect(await mediaKeys()).toEqual(keys);
    expect(await storedImages()).toEqual(images);
  });

  it("ほかの入力にエラーがあれば画像をアップロードしない", async () => {
    await save([{ ...link("a", "thumb"), url: "nope" }], { a: png() });
    expect(await mediaKeys()).toEqual([]);
  });

  it("DB への保存に失敗したら、アップロードした画像を消し、保存済みの画像は残す", async () => {
    await save([link("a", "thumb")], { a: png() }, png());
    const keys = await mediaKeys();
    await env.DB.exec("CREATE TRIGGER fail_save BEFORE UPDATE ON pages BEGIN SELECT RAISE(ABORT, 'no'); END");
    try {
      const res = await save([link("a", "thumb"), link("b", "card")], { a: png(), b: png() }, png());
      expect(res.status).toBe(500);
    } finally {
      await env.DB.exec("DROP TRIGGER fail_save");
    }
    expect(await mediaKeys()).toEqual(keys);
  });

  it("編集画面は保存済みの画像を行とプレビューに出し、未保存の変更を表示しない", async () => {
    await save([link("a", "card")], { a: png() });
    const { key } = (await storedImages()).a!;
    const html = await (await get("/admin", auth)).text();
    expect(html).toContain(`<img src="/media/${key}" alt="リンク`);
    expect(html).toContain(`class="sk-soft-link-image" src="/media/${key}"`);
    expect(html).not.toContain("未保存の変更があります");
  });
});

describe("画像付きボタンの表示", () => {
  it.each([
    ["soft", "sk-soft"],
    ["editorial", "sk-ed"],
    ["pop", "sk-pop"],
  ] as const)("%s は小と大のレイアウトで、飾りの画像をリンクの中に描く", async (themeKey, prefix) => {
    await save([link("s", "thumb"), link("l", "card"), link("n")], { s: png(), l: png() });
    const { id: studioId } = (await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>())!;
    await saveThemeSettings(createDb(env.DB), studioId, { themeKey, settings: {} });
    await purgePublicPage(`${base}/`);
    const images = await storedImages();
    const html = await publicPage();
    const anchor = (id: string) => html.match(new RegExp(`<a [^>]*data-stat="link:${id}".*?</a>`, "s"))![0];
    const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

    for (const [id, layout, width, height] of [["s", "thumb", "96", "96"], ["l", "card", "640", "360"]] as const) {
      const a = anchor(id);
      expect(attribute(a, "data-layout")).toBe(layout);
      expect(attribute(a, "href")).toBe(`https://example.com/${id}`);
      const img = a.match(/<img [^>]*>/)![0];
      expect(attribute(img, "class")).toBe(`${prefix}-link-image`);
      expect(attribute(img, "src")).toBe(`/media/${images[id]!.key}`);
      expect(attribute(img, "alt")).toBe("");
      expect(attribute(img, "width")).toBe(width);
      expect(attribute(img, "height")).toBe(height);
      expect(attribute(img, "loading")).toBe("lazy");
      expect(a.replace(/<[^>]*>/g, "")).toContain(`L-${id}`);
    }
    expect(anchor("n")).not.toContain("<img");
    expect(anchor("n")).not.toContain("data-layout");
  });
});
