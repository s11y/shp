import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { matchesAny } from "@shp/app-sdk";
import manifest from "../shp.app";
import { sniffImageType } from "../src/storage/r2";
import { forgedIdentityHeaders, get, identityHeaders, resetDb } from "./helpers";
import { THEME_KEYS } from "../src/domain/theme";

const base = "http://example.com";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

let auth: Record<string, string> = {};

type Payload = {
  displayName?: string;
  bio?: string;
  textColor?: string;
  pageTitle?: string;
  blocks?: (({ kind: "link"; id: string; label: string; url: string; color?: string; textColor?: string; icon?: string } | { kind: "heading" | "text"; id: string; text: string }) & {
    showFrom?: string;
    showUntil?: string;
  })[];
  sns?: { platform: string; url: string }[];
  removeAvatar?: boolean;
};

// What the editor posts: the content as one JSON field, the theme's choices as fields of their own.
function editorForm(payload: Payload, fields: Record<string, string | File> = {}) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks: [], sns: [], removeAvatar: false, ...payload }));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
const post = (body: FormData) => exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body });
const save = (payload: Payload, avatar?: File) => post(editorForm(payload, avatar && { avatar }));
const saveTheme = (fields: Record<string, string | File>) => post(editorForm({}, fields));

const storedSections = async () =>
  JSON.parse((await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>())!.sections);

const asLink = <T extends { id: string }>(link: T) => ({ kind: "link" as const, ...link });

async function mediaKeys() {
  return (await env.MEDIA.list()).objects.map((o) => o.key);
}

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("表示名", () => {
  it.each(["", "  "])("空（%j）でも保存できる", async (displayName) => {
    await save({ displayName: "Hana" });
    await save({ displayName });
    expect((await storedSections())[0]).toMatchObject({ type: "profile", displayName: "" });
  });

  it("101 文字は保存できず、入力欄にエラーが出る", async () => {
    const html = await (await save({ displayName: "あ".repeat(101) })).text();
    expect(html).toContain('id="displayName-error"');
    expect(await storedSections()).toEqual([]);
  });
});

describe("ページタイトル", () => {
  const publicPage = async () => (await get("/")).text();

  it("保存するとタブと共有時のタイトルになり、表示名は変わらない", async () => {
    await save({ displayName: "Hana", pageTitle: " Hana のリンク集 " });
    const html = await publicPage();
    expect(html).toContain("<title>Hana のリンク集</title>");
    expect(html).toContain('<meta property="og:title" content="Hana のリンク集"/>');
    expect(html).toMatch(/<h1[^>]*>Hana<\/h1>/);
    const admin = await (await get("/admin", auth)).text();
    expect(admin).toMatch(/<input[^>]*name="pageTitle"[^>]*value="Hana のリンク集"/);
    for (const page of [html, admin]) expect(page).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
    // The admin's own tab does not take the public page's name.
    expect(admin.match(/<title>.*?<\/title>/g)).toEqual(["<title>stagekit</title>"]);
  });

  it.each(["", "  "])("空（%j）に戻すと表示名を使う", async (pageTitle) => {
    await save({ displayName: "Hana", pageTitle: "リンク集" });
    await save({ displayName: "Hana", pageTitle });
    expect(await publicPage()).toContain("<title>Hana</title>");
    expect((await storedSections())[0]).not.toHaveProperty("pageTitle");
  });

  it("101 文字は保存できず、入力欄にエラーが出る", async () => {
    const html = await (await save({ pageTitle: "あ".repeat(101) })).text();
    expect(html).toContain('id="pageTitle-error"');
    expect(await storedSections()).toEqual([]);
  });
});

describe("リンクの検証", () => {
  it("不正な URL は保存されず、その入力欄にエラーが出る", async () => {
    const res = await save({ blocks: [asLink({ id: "a", label: "ブログ", url: "not a url" })] });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('id="blocks.0.url-error"');
    expect(html).toContain("URL、電話番号、メールアドレスのいずれかを入力してください");
    expect(await storedSections()).toEqual([]);
  });

  it("エラーのあるリンクは展開されてエラーを示し、他のリンクは畳まれたまま", async () => {
    const html = await (
      await save({
        blocks: [
          asLink({ id: "ok", label: "ブログ", url: "https://example.com/blog" }),
          asLink({ id: "bad", label: "ショップ", url: "example.com/shop" }),
        ],
      })
    ).text();
    expect(html).toMatch(/<input[^>]*id="blocks\.1\.url"[^>]*aria-invalid="true"[^>]*aria-describedby="blocks\.1\.url-error"/);
    expect(html).toContain('id="blocks.1.url-error"');
    expect(html).not.toContain('id="blocks.0.url"');
    expect(html).toContain("ブログ");
  });

  it("javascript: URL も保存できない", async () => {
    await save({ blocks: [asLink({ id: "a", label: "x", url: "javascript:alert(1)" })] });
    expect(await storedSections()).toEqual([]);
  });
});

describe("予約の動線の保存", () => {
  const pinned = (id: string) => asLink({ id, label: id, url: `https://example.com/${id}`, pinned: true });

  it("電話番号とメールアドレスはそのまま入力でき、電話とメールのリンクになる", async () => {
    await save({
      blocks: [
        asLink({ id: "t", label: "電話", url: "03-1234-5678", openInBrowser: true }),
        asLink({ id: "m", label: "メール", url: "hana@example.com" }),
      ],
    });
    const [, section] = (await storedSections()) as any[];
    expect(section.blocks).toEqual([
      { kind: "link", id: "t", label: "電話", url: "tel:0312345678" },
      { kind: "link", id: "m", label: "メール", url: "mailto:hana@example.com" },
    ]);
  });

  it("3 つまで固定でき、4 つ目は保存せず、その行にエラーを出す", async () => {
    await save({ blocks: ["a", "b", "c"].map(pinned) });
    const before = (await storedSections()) as any[];
    expect(before[1].blocks.map((b: any) => b.pinned)).toEqual([true, true, true]);
    const html = await (await save({ blocks: ["a", "b", "c", "d"].map(pinned) })).text();
    expect(html).toContain("画面下に固定できるリンクは 3 つまでです");
    expect(html).toContain('id="blocks.3.url"');
    expect(html).not.toContain('id="blocks.2.url"');
    expect(await storedSections()).toEqual(before);
  });
});

describe("見出しとテキストの保存", () => {
  const link = asLink({ id: "l", label: "ブログ", url: "https://example.com/blog" });
  const editor = async () => (await exports.default.fetch(`${base}/admin`, { headers: auth })).text();

  it("リンクと混ぜた順序のまま保存し、前後の余白を除き、テキストの改行と字下げは残す", async () => {
    await save({
      blocks: [
        { kind: "heading", id: "h", text: "  お知らせ " },
        link,
        { kind: "text", id: "t", text: "　1 行目\n\n2 行目\n\n" },
      ],
    });
    expect(await storedSections()).toContainEqual({
      type: "blocks",
      blocks: [{ kind: "heading", id: "h", text: "お知らせ" }, link, { kind: "text", id: "t", text: "　1 行目\n\n2 行目" }],
    });
    const html = await editor();
    expect(html.indexOf("お知らせ")).toBeLessThan(html.indexOf("ブログ"));
    expect(html.indexOf("ブログ")).toBeLessThan(html.indexOf("2 行目"));
    expect(html).not.toContain("未保存の変更があります");
  });

  it("空や長すぎる見出しとテキストは保存せず、その行を開いてエラーを出す", async () => {
    const html = await (
      await save({
        blocks: [
          { kind: "heading", id: "h", text: "   " },
          link,
          { kind: "text", id: "t", text: "あ".repeat(1001) },
        ],
      })
    ).text();
    expect(html).toContain('id="blocks.0.text-error"');
    expect(html).toContain("見出しを入力してください");
    expect(html).toMatch(/<textarea[^>]*id="blocks\.2\.text"[^>]*aria-invalid="true"/);
    expect(html).toContain("テキストは 1000 文字以内で入力してください");
    expect(html).not.toContain('id="blocks.1.label"');
    expect(await storedSections()).toEqual([]);
  });

  it("知らない種類のブロックは受け付けない", async () => {
    const html = await (await save({ blocks: [{ kind: "video", id: "v", text: "x" } as never] })).text();
    expect(html).toContain("フォームの内容を読み取れませんでした");
    expect(await storedSections()).toEqual([]);
  });
});

describe("並べ替え", () => {
  it("保存した順序が公開ページと再読み込みで保たれる", async () => {
    const link = (id: string) => asLink({ id, label: `L-${id}`, url: `https://example.com/${id}` });
    await save({ blocks: [link("1"), link("3"), link("2")] });
    const content = (await storedSections()).find((s: { type: string }) => s.type === "blocks");
    expect(content.blocks.map((i: { id: string }) => i.id)).toEqual(["1", "3", "2"]);
    const html = await (await exports.default.fetch(`${base}/`)).text();
    expect(html.indexOf("L-3")).toBeLessThan(html.indexOf("L-2"));
    const admin = await (await exports.default.fetch(`${base}/admin`, { headers: auth })).text();
    expect(admin.indexOf("L-3")).toBeLessThan(admin.indexOf("L-2"));
  });
});

describe("編集画面", () => {
  it("読み込み直後は未保存の変更を表示しない", async () => {
    await save({ blocks: [asLink({ id: "a", label: "ブログ", url: "https://example.com/blog" })] });
    const html = await (await exports.default.fetch(`${base}/admin`, { headers: auth })).text();
    expect(html).toContain("ブログ");
    expect(html).not.toContain("未保存の変更があります");
  });
});

describe("アバターのアップロード", () => {
  it("画像以外は拒否する（クライアントが image/png と名乗っても）", async () => {
    const res = await save({}, new File(["<html>not an image</html>"], "a.png", { type: "image/png" }));
    expect(await res.text()).toContain("PNG・JPEG・WebP・GIF");
    expect(await mediaKeys()).toEqual([]);
    expect(await storedSections()).toEqual([]);
  });

  it("5MB を超えるファイルは拒否する", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    const res = await save({}, new File([big], "big.png", { type: "image/png" }));
    expect(await res.text()).toContain("5MB 以下");
    expect(await mediaKeys()).toEqual([]);
  });

  it("保存すると /media/<key> から保存時の content-type で配信し、差し替えると古い画像を消す", async () => {
    await save({}, new File([PNG], "a.bin", { type: "application/octet-stream" }));
    const [first] = await mediaKeys();
    expect(first).toMatch(/^avatars\/[0-9a-f-]{36}\.png$/);
    const media = await exports.default.fetch(`${base}/media/${first}`);
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/png");
    expect(media.headers.get("cache-control")).toContain("immutable");
    expect((await media.arrayBuffer()).byteLength).toBe(PNG.byteLength);
    expect(await (await exports.default.fetch(`${base}/`)).text()).toContain(`/media/${first}`);

    await save({}, new File([PNG], "b.png", { type: "image/png" }));
    const keys = await mediaKeys();
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toBe(first);
    expect((await exports.default.fetch(`${base}/media/${first}`)).status).toBe(404);
  });

  it("保存後 /media は不正なキーに 404 を返す", async () => {
    expect((await exports.default.fetch(`${base}/media/../secret`)).status).toBe(404);
    expect((await exports.default.fetch(`${base}/media/avatars/x.png`)).status).toBe(404);
  });
});

describe("保存時の公開ページ", () => {
  it("保存するとキャッシュが消え、直ちに反映される", async () => {
    await save({ displayName: "Before" });
    expect(await (await exports.default.fetch(`${base}/`)).text()).toContain("Before");
    await save({ displayName: "After" });
    expect(await (await exports.default.fetch(`${base}/`)).text()).toContain("After");
  });

  it("本人情報が無ければ保存できず、何も変わらない", async () => {
    await save({ displayName: "Before" });
    auth = {};
    const res = await save({ displayName: "x" });
    expect(res.status).toBe(401);
    auth = await identityHeaders("owner");
    expect(await (await exports.default.fetch(`${base}/`)).text()).not.toContain(">x</h1>");
  });
});

describe("sniffImageType", () => {
  it("4 形式を判別し、それ以外は null", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBP"))).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WAVE"))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode("<svg"))).toBeNull();
  });
});

describe("テーマ", () => {
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();
  const storedTheme = () => env.DB.prepare("SELECT theme_key, settings FROM themes_settings").first<{ theme_key: string; settings: string }>();

  it("テーマを保存すると公開ページが変わり、キャッシュも更新される", async () => {
    await save({ displayName: "Hana" });
    expect(await publicPage()).toContain("sk-soft");
    const res = await saveTheme({ themeKey: "pop" });
    expect(await res.text()).toContain("保存しました");
    const html = await publicPage();
    expect(html).toContain("sk-pop");
    expect(html).not.toContain("sk-soft");
  });

  it("不正なテーマ名は拒否し、保存済みの値を変えない", async () => {
    await save({ displayName: "Hana" });
    const before = await storedTheme();
    const badKey = await saveTheme({ themeKey: "neon" });
    expect(badKey.status).toBe(200);
    expect(await badKey.text()).toContain("テーマを選んでください");
    expect(await storedTheme()).toEqual(before);
  });

  it("選んだフォントを保存して公開ページに使い、テーマの標準に戻すと消える", async () => {
    await save({ displayName: "Hana" });
    expect(await (await saveTheme({ themeKey: "pop", font: "klee-one" })).text()).toContain("保存しました");
    expect((await storedTheme())?.settings).toBe('{"font":"klee-one"}');
    expect(await publicPage()).toContain("family=Klee+One");
    // A form without the field keeps the choice.
    await saveTheme({ themeKey: "soft" });
    expect((await storedTheme())?.settings).toBe('{"font":"klee-one"}');
    await saveTheme({ themeKey: "soft", font: "" });
    expect((await storedTheme())?.settings).toBe("{}");
    expect(await publicPage()).not.toContain("family=Klee+One");
  });

  it("知らないフォントは拒否し、保存済みの値を変えない", async () => {
    await save({ displayName: "Hana" });
    await saveTheme({ themeKey: "soft", font: "klee-one" });
    const before = await storedTheme();
    const res = await saveTheme({ themeKey: "pop", font: "comic-sans" });
    expect(await res.text()).toContain("フォントを選んでください");
    expect(await storedTheme()).toEqual(before);
  });

  it("選んだボタンの形と塗りを保存して公開ページに使い、テーマの標準に戻すと消える", async () => {
    await save({ displayName: "Hana" });
    expect(await (await saveTheme({ themeKey: "pop", buttonShape: "pill", buttonFill: "outline" })).text()).toContain("保存しました");
    expect(JSON.parse((await storedTheme())!.settings)).toEqual({ buttonShape: "pill", buttonFill: "outline" });
    expect(await publicPage()).toContain('<div class="sk-pop" data-button-shape="pill" data-button-fill="outline">');
    // A form without the fields keeps the choices.
    await saveTheme({ themeKey: "soft" });
    expect(JSON.parse((await storedTheme())!.settings)).toEqual({ buttonShape: "pill", buttonFill: "outline" });
    await saveTheme({ themeKey: "soft", buttonShape: "", buttonFill: "" });
    expect((await storedTheme())?.settings).toBe("{}");
    expect(await publicPage()).toContain('<div class="sk-soft">');
  });

  it.each([
    ["buttonShape", "circle", "ボタンの形を選んでください"],
    ["buttonFill", "gradient", "ボタンの塗りを選んでください"],
  ])("知らない %s は拒否し、保存済みの値を変えない", async (name, value, message) => {
    await save({ displayName: "Hana" });
    await saveTheme({ themeKey: "soft", buttonShape: "square", buttonFill: "solid" });
    const before = await storedTheme();
    const res = await saveTheme({ themeKey: "pop", [name]: value });
    expect(await res.text()).toContain(message);
    expect(await storedTheme()).toEqual(before);
  });

  it("編集画面のテーマ選択はすべてのテーマをラジオで出す", async () => {
    const html = await (await get("/admin?tab=design", auth)).text();
    for (const key of THEME_KEYS) expect(html).toContain(`value="${key}"`);
    expect(html).toContain('type="radio"');
  });
});

describe("リンクの色の保存", () => {
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();

  it("ページ画面で付けたリンクごとの色が公開ページに出て、外すと消える", async () => {
    const a = asLink({ id: "a", label: "A", url: "https://example.com/a" });
    const b = asLink({ id: "b", label: "B", url: "https://example.com/b" });
    await save({ blocks: [{ ...a, color: "#0b2545" }, { ...b, color: "#fff1a8" }] });
    const html = await publicPage();
    expect(html).toMatch(/--sk-link-bg:#0b2545;--sk-link-fg:#ffffff" href="https:\/\/example.com\/a"/);
    expect(html).toMatch(/--sk-link-bg:#fff1a8;--sk-link-fg:#111111" href="https:\/\/example.com\/b"/);
    await save({ blocks: [a, b] });
    expect(await publicPage()).not.toContain("--sk-link-bg");
    expect(await storedSections()).toContainEqual({ type: "blocks", blocks: [a, b] });
  });

  it("リンクの不正な色は保存せず、その行を開いてエラーを出す", async () => {
    const res = await save({ blocks: [asLink({ id: "a", label: "A", url: "https://example.com/a", color: "red" })] });
    const html = await res.text();
    expect(html).toContain("#rrggbb 形式");
    expect(html).toContain('id="blocks.0.url"');
    expect(await storedSections()).toEqual([]);
  });
});

describe("リンクのアイコンの保存", () => {
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();
  const link = asLink({ id: "a", label: "A", url: "https://example.com/a" });

  it("保存すると公開ページのリンクに出て、外すと消える", async () => {
    await save({ blocks: [{ ...link, icon: "instagram" }] });
    expect(await storedSections()).toContainEqual({ type: "blocks", blocks: [{ ...link, icon: "instagram" }] });
    expect(await publicPage()).toMatch(/<a [^>]*href="https:\/\/example.com\/a"[^>]*><span[^>]*><svg/);
    await save({ blocks: [link] });
    expect(await publicPage()).not.toContain("<svg");
  });

  it("知らないアイコンは保存しない", async () => {
    await save({ blocks: [{ ...link, icon: "unknown" }] });
    expect(await storedSections()).toEqual([]);
  });
});

describe("リンクの文字の色の保存", () => {
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();
  const link = asLink({ id: "a", label: "A", url: "https://example.com/a" });

  it("ボタンの色とは別に保存して公開ページに出し、外すと消える", async () => {
    await save({ blocks: [{ ...link, color: "#0b2545", textColor: "#ffe14d" }] });
    expect(await publicPage()).toContain("--sk-link-bg:#0b2545;--sk-link-fg:#ffe14d;--sk-link-text:#ffe14d");
    expect(await storedSections()).toContainEqual({ type: "blocks", blocks: [{ ...link, color: "#0b2545", textColor: "#ffe14d" }] });
    await save({ blocks: [{ ...link, color: "#0b2545" }] });
    expect(await publicPage()).not.toContain("--sk-link-text");
    expect(await storedSections()).toContainEqual({ type: "blocks", blocks: [{ ...link, color: "#0b2545" }] });
  });

  it("不正な色は保存せず、その行を開いて文字の色の欄にエラーを出す", async () => {
    const html = await (await save({ blocks: [{ ...link, textColor: "red" }] })).text();
    expect(html).toMatch(/<div role="group" aria-label="Aの文字の色" aria-describedby=.*?#rrggbb 形式/s);
    expect(await storedSections()).toEqual([]);
  });
});

describe("文字の色の保存", () => {
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();
  const editor = async () => (await exports.default.fetch(`${base}/admin`, { headers: auth })).text();
  const choice = (html: string) => html.match(/<div role="group" aria-label="文字の色".*?<\/div>/s)![0];

  it("付けた色が公開ページと編集画面の両方のタブに出て、外すと消える", async () => {
    await save({ textColor: "#1f4e79" });
    expect(await publicPage()).toContain("color:#1f4e79");
    expect(choice(await editor())).toContain('style="background:#1f4e79');
    expect(await (await get("/admin?tab=design", auth)).text()).toContain("color:#1f4e79");
    await save({});
    expect(await publicPage()).not.toContain("color:#1f4e79");
    expect((await storedSections())[0]).not.toHaveProperty("textColor");
  });

  it("不正な色は保存せず、エラーを出す", async () => {
    const html = await (await save({ textColor: "red" })).text();
    expect(choice(html)).toContain("#rrggbb 形式");
    expect(await storedSections()).toEqual([]);
  });

  it("背景の色に近い色を選んでいると読みにくいと知らせる", async () => {
    await save({ textColor: "#ffffff" });
    expect(await editor()).toContain("読みにくくなります");
    await save({ textColor: "#1f4e79" });
    expect(await editor()).not.toContain("読みにくくなります");
  });
});

describe("背景画像", () => {
  const saveBackground = (fields: Record<string, string>, file?: File) => saveTheme({ themeKey: "soft", ...fields, ...(file && { background: file }) });
  const png = () => new File([PNG], "bg.bin", { type: "application/octet-stream" });
  const publicPage = async () => (await exports.default.fetch(`${base}/`)).text();
  const storedSettings = async () =>
    JSON.parse((await env.DB.prepare("SELECT settings FROM themes_settings").first<{ settings: string }>())!.settings);
  const mediaStatus = async (key: string) => (await exports.default.fetch(`${base}/media/${key}`)).status;

  it("保存すると backgrounds/ に置かれ、公開ページがその URL と暗さで描画し、/media が長期キャッシュで配信する", async () => {
    expect(await publicPage()).not.toContain("sk-photo");
    await saveBackground({ dim: "45" }, png());
    const [key] = await mediaKeys();
    expect(key).toMatch(/^backgrounds\/[0-9a-f-]{36}\.png$/);
    const html = await publicPage();
    expect(html).toContain(`/media/${key}`);
    expect(html).toContain("rgb(0 0 0 / 45%)");
    const media = await exports.default.fetch(`${base}/media/${key}`);
    expect(media.headers.get("content-type")).toBe("image/png");
    expect(media.headers.get("cache-control")).toContain("immutable");
  });

  it("暗さを指定しなければ 30%", async () => {
    await saveBackground({}, png());
    expect(await publicPage()).toContain("rgb(0 0 0 / 30%)");
  });

  it("画像を選ばずに保存しても背景と暗さは残る", async () => {
    await saveBackground({ dim: "45" }, png());
    const before = (await storedSettings()).background;
    await saveBackground({ themeKey: "pop" });
    expect((await storedSettings()).background).toEqual(before);
    expect(await publicPage()).toContain(`/media/${before.key}`);
    expect(await mediaStatus(before.key)).toBe(200);
  });

  it("差し替えると古い画像を消す", async () => {
    await saveBackground({}, png());
    const [first] = await mediaKeys();
    await saveBackground({}, png());
    const keys = await mediaKeys();
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toBe(first);
    expect(await mediaStatus(first!)).toBe(404);
    expect(await publicPage()).not.toContain(first);
  });

  it("削除すると公開ページから消え、画像も消える", async () => {
    await saveBackground({}, png());
    const [key] = await mediaKeys();
    await publicPage();
    await saveBackground({ removeBackground: "1" });
    expect(await publicPage()).not.toContain("sk-photo");
    expect(await storedSettings()).toEqual({});
    expect(await mediaKeys()).toEqual([]);
    expect(await mediaStatus(key!)).toBe(404);
  });

  it("画像以外と 5MB 超は拒否し、保存済みの背景を残す", async () => {
    await saveBackground({}, png());
    const keys = await mediaKeys();
    const settings = await storedSettings();
    const fake = await saveBackground({}, new File(["<svg/>"], "a.png", { type: "image/png" }));
    expect(await fake.text()).toContain("PNG・JPEG・WebP・GIF の画像を選んでください");
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    const large = await saveBackground({}, new File([big], "big.png", { type: "image/png" }));
    expect(await large.text()).toContain("5MB 以下");
    expect(await mediaKeys()).toEqual(keys);
    expect(await storedSettings()).toEqual(settings);
  });

  it.each(["81", "-1", "10.5", "x"])("暗さ %s は拒否し、画像も保存しない", async (dim) => {
    const before = await storedSettings();
    const res = await saveBackground({ dim }, png());
    expect(await res.text()).toContain("入力内容を確認してください");
    expect(await mediaKeys()).toEqual([]);
    expect(await storedSettings()).toEqual(before);
  });

  it("背景を設定してもアバターの画像は消えない", async () => {
    await save({}, new File([PNG], "a.png", { type: "image/png" }));
    const [avatar] = await mediaKeys();
    await saveBackground({}, png());
    await saveBackground({ removeBackground: "1" });
    expect(await mediaKeys()).toEqual([avatar]);
  });
});

describe("内容とデザインをまとめて保存する", () => {
  const png = () => new File([PNG], "a.png", { type: "image/png" });
  const stored = async () => [
    await storedSections(),
    await env.DB.prepare("SELECT theme_key, settings FROM themes_settings").first(),
    await mediaKeys(),
  ];

  it("1 回の保存で両方が公開ページに出る", async () => {
    await post(editorForm({ displayName: "Both" }, { themeKey: "pop", avatar: png(), background: png() }));
    const html = await (await get("/")).text();
    expect(html).toContain("Both");
    expect(html).toContain("sk-pop");
    expect((await mediaKeys()).map((key) => key.split("/")[0])).toEqual(["avatars", "backgrounds"]);
  });

  it.each([
    ["デザイン", { displayName: "New" }, { themeKey: "neon" }],
    ["内容", { displayName: "あ".repeat(101) }, { themeKey: "pop" }],
  ])("%s にエラーがあれば、どちらも保存しない", async (_, payload, fields) => {
    await save({ displayName: "Hana" });
    const before = await stored();
    expect(await (await post(editorForm(payload, { ...fields, avatar: png(), background: png() }))).text()).toContain("入力内容を確認してください");
    expect(await stored()).toEqual(before);
  });

  it("以前のテーマ画面の URL はデザインのタブを開く", async () => {
    const res = await exports.default.fetch(`${base}/admin/theme`, { headers: auth, redirect: "manual" });
    expect([res.status, res.headers.get("location")]).toEqual([302, "/admin?tab=design"]);
  });
});

describe("マニフェスト", () => {
  it("管理画面が使うすべての URL（React Router の .data を含む）を protected に含め、公開ページは含めない", () => {
    for (const path of ["/admin", "/admin/theme", "/admin.data", "/admin/theme.data"]) {
      expect(matchesAny(path, manifest.protected), path).toBe(true);
    }
    for (const path of ["/", "/_root.data", "/media/avatars/a.png", "/administrator"]) {
      expect(matchesAny(path, manifest.protected), path).toBe(false);
    }
  });
});

describe("本人情報", () => {
  it("トークン無しの /admin と /admin/theme は 401", async () => {
    expect((await get("/admin")).status).toBe(401);
    expect((await get("/admin/theme")).status).toBe(401);
    expect((await exports.default.fetch(`${base}/admin?index`, { method: "POST", body: new FormData() })).status).toBe(401);
  });

  it("別の鍵で署名した本人情報は 401", async () => {
    expect((await get("/admin", await forgedIdentityHeaders())).status).toBe(401);
  });

  it("期限切れの本人情報は 401", async () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect((await get("/admin", await identityHeaders("owner", { now: old }))).status).toBe(401);
  });

  it("別のアプリ宛ての本人情報は 401", async () => {
    expect((await get("/admin", await identityHeaders("owner", { aud: "other-app" }))).status).toBe(401);
  });

  it("owner・admin・member のどれでも管理画面を開け、操作者のメールアドレスが出る", async () => {
    for (const role of ["owner", "admin", "member"] as const) {
      const res = await get("/admin", await identityHeaders(role));
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`${role}@example.com`);
    }
  });

  it("サイドバーはゲートウェイのアカウント画面とログアウトを指し、ユーザー管理は出ない", async () => {
    const html = await (await get("/admin", auth)).text();
    expect(html).toContain('href="/_gateway/account"');
    expect(html).toMatch(/<form[^>]*method="post"[^>]*action="\/_gateway\/logout"|<form[^>]*action="\/_gateway\/logout"[^>]*method="post"/);
    // Logging out is in the menu that the operator's own name opens.
    const menu = html.match(/<button[^>]*popoverTarget="([^"]+)"[^>]*>(?:(?!<\/button>).)*@example\.com/i)![1];
    expect(html).toMatch(new RegExp(`id="${menu}"[^>]*popover="auto"[^>]*><form[^>]*action="/_gateway/logout"`));
    expect(html).not.toContain("/admin/users");
    expect(html).not.toContain("/admin/account");
  });

  it("member はページとテーマを保存できる", async () => {
    auth = await identityHeaders("member");
    expect((await save({ displayName: "ByMember" })).status).toBe(200);
    expect(await (await exports.default.fetch(`${base}/`)).text()).toContain("ByMember");
    const res = await saveTheme({ themeKey: "pop" });
    expect(await res.text()).toContain("保存しました");
    expect(await (await exports.default.fetch(`${base}/`)).text()).toContain("sk-pop");
  });

  it("最初に /admin を開いた運営者がスタジオを 1 つ作る", async () => {
    await resetDb();
    await Promise.all([get("/admin", auth), get("/admin", auth), get("/admin", auth)]);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM studios").first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM pages").first<{ n: number }>())!.n).toBe(1);
  });

  it("公開ページは本人情報なしで表示でき、スタジオが無くても空のページを返す", async () => {
    await resetDb();
    const empty = await get("/");
    expect(empty.status).toBe(200);
    await save({ displayName: "Public" });
    expect(await (await get("/")).text()).toContain("Public");
  });

  it("廃止したルートは 404（本人情報があっても）", async () => {
    for (const path of ["/setup", "/admin/login", "/admin/logout", "/admin/users", "/admin/account", "/api/auth/sign-in/email", "/api/auth/get-session"]) {
      expect((await get(path)).status, `GET ${path}`).toBe(404);
      expect((await get(path, auth)).status, `GET ${path} (identity)`).toBe(404);
    }
    expect((await exports.default.fetch(`${base}/api/auth/sign-in/email`, { method: "POST", body: "{}" })).status).toBe(404);
    expect((await exports.default.fetch(`${base}/admin/logout`, { method: "POST", headers: auth })).status).toBe(404);
  });
});

describe("操作の結果の通知（フラッシュ）", () => {
  // The single-fetch response the browser reads: the action's return value, strings written as they are.
  const actionResult = async (body: FormData) =>
    (await exports.default.fetch(`${base}/admin.data?index`, { method: "POST", headers: auth, body })).text();

  it.each([
    ["内容", editorForm({ displayName: "Hana" })],
    ["デザイン", editorForm({}, { themeKey: "pop" })],
  ])("%s の保存に成功すると success を返す", async (_, body) => {
    const text = await actionResult(body);
    expect(text).toContain('"success","text","保存しました"');
  });

  it.each([
    ["内容", editorForm({ displayName: "あ".repeat(101) }), "入力内容を確認してください。"],
    ["デザイン", editorForm({}, { themeKey: "neon" }), "入力内容を確認してください。"],
    ["読み取れないフォーム", new FormData(), "フォームの内容を読み取れませんでした"],
  ])("%s が保存できないと error を返す", async (_, body, message) => {
    const text = await actionResult(body);
    expect(text).toContain('"error"');
    expect(text).toContain(message);
    expect(text).not.toContain('"success"');
  });
});

describe("表示期間", () => {
  const link = asLink({ id: "a", label: "ブログ", url: "https://example.com/blog" });
  const period = { showFrom: "2027-01-10T20:00", showUntil: "2027-01-20T23:59" };
  const editor = async () => (await get("/admin", auth)).text();
  const storedBlocks = async () => (await storedSections()).find((s: { type: string }) => s.type === "blocks").blocks;

  it("保存した期間が編集画面に出て、外して保存すると消える", async () => {
    await save({ blocks: [{ ...link, ...period }] });
    expect(await storedBlocks()).toEqual([{ ...link, ...period }]);
    // The row is collapsed: the period is in what the editor will post back, and on the row's chip.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2027-01-01T00:00:00+09:00") });
    // An identity is only good around the time it was signed.
    auth = await identityHeaders("owner");
    const html = await editor();
    vi.useRealTimers();
    expect(html).toContain("&quot;showFrom&quot;:&quot;2027-01-10T20:00&quot;,&quot;showUntil&quot;:&quot;2027-01-20T23:59&quot;");
    expect(html).toContain(">1/10 20:00 から</span>");
    expect(html).not.toContain("未保存の変更があります");

    auth = await identityHeaders("owner");
    await save({ blocks: [link] });
    expect(await storedBlocks()).toEqual([link]);
  });

  it("終了が開始以前なら保存せず、終了の欄にエラーを出す", async () => {
    const html = await (await save({ blocks: [{ ...link, showFrom: period.showUntil, showUntil: period.showFrom }] })).text();
    expect(html).toContain('id="blocks.0.showUntil-error"');
    expect(html).toContain("表示終了は表示開始より後にしてください");
    expect(html).not.toContain('id="blocks.0.showFrom-error"');
    expect(await storedSections()).toEqual([]);
  });

  it("読めない日時はフォーム全体ではなくその欄のエラーになる", async () => {
    const html = await (await save({ blocks: [{ ...link, showFrom: "あした" }] })).text();
    expect(html).toContain('id="blocks.0.showFrom-error"');
    expect(html).toContain("日時を正しく入力してください");
    expect(html).not.toContain("フォームの内容を読み取れませんでした");
    expect(await storedSections()).toEqual([]);
  });
});
