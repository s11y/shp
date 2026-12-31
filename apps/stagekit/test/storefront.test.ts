import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contrast, readableOn } from "../app/themes/color";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, createPage, createStudio, saveThemeSettings } from "../src/db/repo";
import type { Section } from "../src/domain/section";
import { THEME_KEYS, type ThemeKey } from "../src/domain/theme";
import { THEME_CLASSES, themeClasses } from "./theme-classes";

const db = createDb(env.DB);
const URL_ = "http://example.com/";
const get = () => exports.default.fetch(URL_, { redirect: "manual" });

async function seed(sections: Section[], theme?: Parameters<typeof saveThemeSettings>[2]) {
  const studio = await createStudio(db, { handle: "demo", name: "Demo Studio" });
  await createPage(db, studio.id, { title: "Demo Page", sections });
  if (theme) await saveThemeSettings(db, studio.id, theme);
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM studios");
  await purgePublicPage(URL_);
});

const full: Section[] = [
  { type: "profile", avatarKey: "avatars/a b.png", displayName: "Hana", bio: "はじめまして" },
  {
    type: "blocks",
    blocks: [
      { kind: "link", id: "1", label: "ブログ", url: "https://example.com/blog" },
      { kind: "link", id: "2", label: "ショップ", url: "https://example.com/shop?a=1&b=2", color: "#0b2545" },
    ],
  },
  {
    type: "sns",
    accounts: [
      { platform: "x", url: "https://x.com/hana" },
      { platform: "line", url: "https://line.me/R/ti/p/@hana" },
    ],
  },
];

// The outline ink of a #0b2545 link: the color itself where it already reads on the page, lighter on a dark one.
const NAVY_INK: Record<ThemeKey, string> = { soft: "#0b2545", editorial: "#0b2545", pop: "#0b2545", mono: "#0b2545", night: "#8c99a8", pastel: "#0b2545" };

describe("sections", () => {
  it("3 種のセクションを順に描画する", async () => {
    await seed(full);
    const res = await get();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('src="/media/avatars/a%20b.png"');
    expect(html).toContain(">Hana</h1>");
    expect(html).toContain("はじめまして");
    expect(html).toContain('href="https://example.com/blog"');
    expect(html).toContain('href="https://example.com/shop?a=1&amp;b=2"');
    expect(html).toContain('aria-label="X"');
    expect(html).toContain('aria-label="LINE"');
    expect(html.indexOf("sk-soft-profile")).toBeLessThan(html.indexOf("sk-soft-blocks"));
    expect(html.indexOf("sk-soft-blocks")).toBeLessThan(html.indexOf("sk-soft-sns"));
  });

  it("avatarKey が null なら img を出さず頭文字を出す", async () => {
    await seed([{ type: "profile", avatarKey: null, displayName: "Hana", bio: "" }]);
    const html = await (await get()).text();
    expect(html).not.toContain("<img");
    expect(html).toMatch(/sk-soft-avatar-placeholder[^>]*>H</);
  });

  it("sections が空でも 200 を返す", async () => {
    await seed([]);
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>Demo Page</title>");
  });
});

describe("themes", () => {
  // A family that only this theme's stylesheet asks for.
  const ownFonts: Record<ThemeKey, string> = {
    soft: "Zen+Maru+Gothic",
    editorial: "Shippori+Mincho",
    pop: "Dela+Gothic+One",
    mono: "IBM+Plex+Sans+JP",
    night: "M+PLUS+1",
    pastel: "M+PLUS+Rounded+1c",
  };
  const themes = THEME_KEYS.map((themeKey) => ({ themeKey, className: THEME_CLASSES[themeKey], font: ownFonts[themeKey] }));

  it.each(themes)("$themeKey は 3 種のセクションを描画し、Powered by の表記を出さない", async ({ themeKey, className }) => {
    await seed(full, { themeKey, settings: {} });
    const html = await (await get()).text();
    expect(html).toContain(`class="${className}`);
    expect(html).toContain(">Hana<");
    expect(html).toContain('href="https://example.com/blog"');
    expect(html).toContain("ブログ");
    expect(html).toContain("ショップ");
    expect(html).toContain("はじめまして");
    expect(html).toContain('href="https://x.com/hana"');
    expect(html).not.toContain("Powered by");
  });

  it.each(themes)("$themeKey は空のセクションでも描画できる", async ({ themeKey, className }) => {
    await seed(
      [
        { type: "profile", avatarKey: null, displayName: "Hana", bio: "" },
        { type: "blocks", blocks: [] },
        { type: "sns", accounts: [] },
      ],
      { themeKey, settings: {} },
    );
    const res = await get();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`class="${className}`);
    expect(html).not.toContain(`${className}-blocks`);
    expect(html).not.toContain('aria-label="SNS"');
  });

  it.each(themes)("$themeKey は自分のフォントだけを読み込む", async ({ themeKey, font }) => {
    await seed(full, { themeKey, settings: {} });
    const html = await (await get()).text();
    for (const other of themes) {
      expect(html.includes(other.font)).toBe(other.font === font);
    }
    expect(html).toContain("display=swap");
    expect(html).toContain('rel="preconnect"');
  });

  const fontStylesheets = (html: string) =>
    [...html.matchAll(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com[^"]*)"/g)].map(([, href]) => href);

  it.each(themes)("$themeKey は選んだフォントだけを読み込み、ページの根に指定する", async ({ themeKey, className }) => {
    await seed(full, { themeKey, settings: { font: "shippori-mincho" } });
    const html = await (await get()).text();
    expect(fontStylesheets(html)).toEqual([
      "https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;700&amp;display=swap",
    ]);
    const style = html.match(new RegExp(`<div class="${className}" style="([^"]*)"`))![1]!;
    for (const name of ["body", "display"]) expect(style).toContain(`--sk-font-${name}:&quot;Shippori Mincho&quot;`);
    expect(style).toContain("--sk-font-display-weight:700");
    expect(style).not.toContain("font-synthesis");
  });

  it("太字のないフォントはブラウザに太字を作らせない", async () => {
    await seed(full, { themeKey: "soft", settings: { font: "yusei-magic" } });
    const html = await (await get()).text();
    expect(html).toMatch(/<div class="sk-soft" style="[^"]*font-synthesis:none/);
  });

  it.each(themes)("$themeKey はフォント未指定ならテーマのフォントを上書きしない", async ({ themeKey, className, font }) => {
    await seed(full, { themeKey, settings: {} });
    const html = await (await get()).text();
    const hrefs = fontStylesheets(html);
    expect(hrefs).toHaveLength(1);
    expect(hrefs[0]).toContain(font);
    expect(html).toContain(`<div class="${className}">`);
    expect(html).not.toContain("--sk-font-");
  });

  it("テーマ未設定なら soft で描画する", async () => {
    await seed(full);
    expect(await (await get()).text()).toContain('class="sk-soft"');
  });
});

describe("見出しとテキスト", () => {
  const page: Section[] = [
    {
      type: "blocks",
      blocks: [
        { kind: "heading", id: "h", text: "お知らせ <3" },
        { kind: "link", id: "1", label: "ブログ", url: "https://example.com/blog" },
        { kind: "text", id: "t", text: "1 行目\n2 行目 <script>alert(1)</script>" },
        { kind: "link", id: "2", label: "ショップ", url: "https://example.com/shop" },
      ],
    },
  ];

  it.each(themeClasses)("%s はリンクの間の順序どおりに描画し、改行を残し、HTML は文字として出す", async (themeKey, prefix) => {
    await seed(page, { themeKey, settings: {} });
    const html = await (await get()).text();
    const heading = html.indexOf(`<h2 class="${prefix}-heading">お知らせ &lt;3</h2>`);
    const text = html.indexOf(`<p class="${prefix}-text">1 行目\n2 行目 &lt;script&gt;alert(1)&lt;/script&gt;</p>`);
    const [blog, shop] = [html.indexOf('href="https://example.com/blog"'), html.indexOf('href="https://example.com/shop"')];
    expect(heading).toBeGreaterThan(-1);
    expect(heading).toBeLessThan(blog);
    expect(blog).toBeLessThan(text);
    expect(text).toBeLessThan(shop);
  });
});

describe("前のビルドのキャッシュ", () => {
  // Its HTML names CSS and JS files that are gone after a deploy.
  it.each([["番号なし", undefined], ["別の番号", "old"]])("%s のコピーは使わず、作り直したページを返す", async (_, build) => {
    await seed(full);
    const headers = { "Cache-Control": "public, max-age=60", ...(build && { "X-Build": build }) };
    await (caches as unknown as { default: Cache }).default.put(URL_, new Response("previous build", { headers }));
    expect(await (await get()).text()).toContain(">Hana</h1>");
  });
});

describe("リンクのアイコン", () => {
  it.each(THEME_KEYS)("%s は選んだリンクのラベルの前にだけ出し、画面下には出さない", async (themeKey) => {
    const link = (id: string, extra: object) => ({ kind: "link" as const, id, label: `ラベル${id}`, url: `https://example.com/${id}`, ...extra });
    await seed([{ type: "blocks", blocks: [link("a", { icon: "line", pinned: true }), link("b", {})] }], { themeKey, settings: {} });
    const html = await (await get()).text();
    expect(html.match(/<svg[^>]*>(?:(?!<\/svg>).)*<\/svg><span>ラベル[ab]<\/span>/gs)).toHaveLength(1);
    expect(html).toMatch(/<\/svg><span>ラベルa<\/span>/);
  });
});

describe("画面下に固定したリンク", () => {
  const link = (id: string, extra: object = {}) => ({ kind: "link" as const, id, label: `ラベル${id}`, url: `https://example.com/${id}`, ...extra });
  const bar = (html: string) => /<nav class="sk-pinned".*?<\/nav>/s.exec(html)?.[0];

  it.each(THEME_KEYS)("%s は固定したリンクだけを、元の場所に加えて画面下にも出す", async (themeKey) => {
    const image = { key: "blocks/00000000-0000-0000-0000-000000000000.png", layout: "card" as const };
    await seed([{ type: "blocks", blocks: [link("a", { pinned: true, image }), link("b"), link("c", { pinned: true, url: "tel:0312345678" })] }], { themeKey, settings: {} });
    const html = await (await get()).text();
    const pinned = bar(html)!;
    expect([...pinned.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(["https://example.com/a", "tel:0312345678"]);
    expect(pinned).toContain('data-stat="link:a"');
    expect(pinned).not.toContain("<img");
    expect(html.replace(pinned, "")).toContain('href="https://example.com/a"');
  });

  it("固定したリンクがないか、表示期間が終わっていれば出さない", async () => {
    await seed([{ type: "blocks", blocks: [link("a"), link("b", { pinned: true, showUntil: "2020-01-01T00:00" })] }]);
    expect(bar(await (await get()).text())).toBeUndefined();
  });
});

describe("リンクの色", () => {
  const SHOP = "https://example.com/shop?a=1&amp;b=2";
  // href -> inline style, for the links that have one.
  const styled = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<a [^>]*>/g)]
        .map(([tag]) => [tag.match(/href="([^"]*)"/)![1]!, tag.match(/style="([^"]*)"/)?.[1]])
        .filter(([, style]) => style),
    );
  const plain: Section[] = [{ type: "blocks", blocks: [{ kind: "link", id: "1", label: "ブログ", url: "https://example.com/blog" }] }];

  it.each(THEME_KEYS)("%s は色を持つリンクだけにその色と読める文字色を付ける", async (themeKey) => {
    await seed(full, { themeKey, settings: {} });
    expect(styled(await (await get()).text())).toEqual({ [SHOP]: `--sk-link-ink:${NAVY_INK[themeKey]};--sk-link-bg:#0b2545;--sk-link-fg:#ffffff` });
  });

  it.each(THEME_KEYS)("%s はどこにも色がなければリンクの色を上書きしない", async (themeKey) => {
    await seed(plain, { themeKey, settings: {} });
    expect(await (await get()).text()).not.toContain("--sk-link-");
  });

  // Every 8th value per channel, so that the mid tones around the white/black crossover are covered.
  it("どんな背景色でも文字とのコントラストは 4.5:1 以上", () => {
    const steps = Array.from({ length: 33 }, (_, i) => Math.min(i * 8, 255).toString(16).padStart(2, "0"));
    let worst = 21;
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const bg = `#${r}${g}${b}`;
      worst = Math.min(worst, contrast(bg, readableOn(bg)));
    }
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });
});

describe("リンクの文字の色", () => {
  const blocks = [
    { kind: "link" as const, id: "both", label: "両方", url: "https://example.com/both", color: "#0b2545", textColor: "#ffe14d" },
    { kind: "link" as const, id: "text", label: "文字だけ", url: "https://example.com/text", textColor: "#ffe14d" },
    { kind: "link" as const, id: "button", label: "ボタンだけ", url: "https://example.com/button", color: "#0b2545" },
    { kind: "link" as const, id: "none", label: "指定なし", url: "https://example.com/none" },
  ];
  const attributes = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<a [^>]*>/g)].map(([tag]) => [
        tag.match(/href="https:\/\/example\.com\/([^"]*)"/)![1]!,
        { color: tag.match(/data-color="([^"]*)"/)?.[1], style: tag.match(/style="([^"]*)"/)?.[1] },
      ]),
    );
  const cases = THEME_KEYS.flatMap((themeKey) =>
    ([undefined, "solid", "outline", "shadow"] as const).map((buttonFill) => [themeKey, buttonFill] as const),
  );

  // The variables are the same under every fill; each theme's CSS picks the ones its fill reads.
  it.each(cases)("%s の塗り %s でも、指定した文字の色はボタンの色と別に出て、指定のないリンクは変わらない", async (themeKey, buttonFill) => {
    await seed([{ type: "blocks", blocks }], { themeKey, settings: { buttonFill } });
    expect(attributes(await (await get()).text())).toEqual({
      both: { color: "#0b2545", style: `--sk-link-ink:${NAVY_INK[themeKey]};--sk-link-bg:#0b2545;--sk-link-fg:#ffe14d;--sk-link-text:#ffe14d` },
      // No button color of its own, so it is not marked as having one.
      text: { color: undefined, style: "--sk-link-fg:#ffe14d;--sk-link-text:#ffe14d" },
      button: { color: "#0b2545", style: `--sk-link-ink:${NAVY_INK[themeKey]};--sk-link-bg:#0b2545;--sk-link-fg:#ffffff` },
      none: { color: undefined, style: undefined },
    });
  });
});

describe("ボタンのデザイン", () => {
  const themes = THEME_KEYS.map((themeKey) => ({ themeKey, root: THEME_CLASSES[themeKey] }));
  const rootTag = (html: string, root: string) => html.match(new RegExp(`<div class="${root}"[^>]*>`))![0];

  it.each(themes)("$themeKey は選んだ形と塗りをページの根に指定し、指定がなければ何も付けない", async ({ themeKey, root }) => {
    await seed(full, { themeKey, settings: { buttonShape: "square", buttonFill: "outline" } });
    expect(rootTag(await (await get()).text(), root)).toBe(`<div class="${root}" data-button-shape="square" data-button-fill="outline">`);

    await env.DB.exec("DELETE FROM studios");
    await purgePublicPage(URL_);
    await seed(full, { themeKey, settings: { buttonFill: "shadow" } });
    expect(rootTag(await (await get()).text(), root)).toBe(`<div class="${root}" data-button-fill="shadow">`);

    await env.DB.exec("DELETE FROM studios");
    await purgePublicPage(URL_);
    await seed(full, { themeKey, settings: {} });
    const html = await (await get()).text();
    expect(rootTag(html, root)).toBe(`<div class="${root}">`);
    expect(html).not.toContain("data-button-");
  });

  it.each(themes)("$themeKey は淡い色のリンクの枠線の色を、ページの上で読める濃さにする", async ({ themeKey }) => {
    // What each theme's CSS paints the page; for a gradient, the spot that text is hardest to read on.
    const pages: Record<ThemeKey, string> = { soft: "#fbf6f0", editorial: "#f5f3ee", pop: "#ffe14d", mono: "#ffffff", night: "#222c4a", pastel: "#ebe5ff" };
    const colors = ["#ffffff", "#ffe14d", "#a8e6cf", "#ffc6d9", "#b4533a", "#808080"];
    const blocks = colors.map((color, i) => ({ kind: "link" as const, id: String(i), label: color, url: "https://example.com", color }));
    await seed([{ type: "blocks", blocks }], { themeKey, settings: { buttonFill: "outline" } });
    const html = await (await get()).text();
    const inks = [...html.matchAll(/--sk-link-ink:(#[0-9a-f]{6})/g)].map(([, ink]) => ink!);
    expect(inks).toHaveLength(colors.length);
    for (const ink of inks) expect(contrast(ink, pages[themeKey])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("表示名が空のプロフィール", () => {
  const unnamed = (rest: { avatarKey?: string; bio?: string }): Section[] => [
    { type: "profile", avatarKey: null, displayName: "", bio: "", ...rest },
  ];
  const htmlOf = async (themeKey: (typeof THEME_KEYS)[number], sections: Section[]) => {
    await seed(sections, { themeKey, settings: {} });
    return (await get()).text();
  };

  it.each(THEME_KEYS)("%s は名前の見出しも頭文字の丸も出さず、紹介文を出す", async (themeKey) => {
    const html = await htmlOf(themeKey, unnamed({ bio: "はじめまして" }));
    expect(html).toContain(">はじめまして</p>");
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("avatar-placeholder");
  });

  it.each(THEME_KEYS)("%s はアバターがあれば出す", async (themeKey) => {
    const html = await htmlOf(themeKey, unnamed({ avatarKey: "avatars/a.png" }));
    expect(html).toContain('src="/media/avatars/a.png"');
    expect(html).not.toContain("<h1");
  });

  it.each(THEME_KEYS)("%s は全部空ならプロフィールの枠ごと出さない", async (themeKey) => {
    const html = await htmlOf(themeKey, unnamed({}));
    expect(html).not.toContain("<header");
    expect(html).not.toContain("PROFILE");
  });

  // The page title starts as the operator's account name.
  it("title はホスト名になり、ページのタイトルを出さない", async () => {
    const html = await htmlOf("soft", unnamed({}));
    expect(html).toContain("<title>example.com</title>");
    expect(html).toContain('<meta property="og:title" content="example.com"/>');
    expect(html).not.toContain("Demo Page");
  });
});

describe("プロフィールの文字の色", () => {
  const profile = (textColor?: string): Section[] => [{ type: "profile", avatarKey: null, displayName: "Hana", bio: "はじめまして", textColor }];
  // The text of each element that has its own style -> that style.
  const styled = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<(?:h1|p|div|header)[^>]* style="([^"]*)"[^>]*>([^<]*)/g)].map(([, style, text]) => [text!, style]),
    );
  const textsOf = (themeKey: string) => ["Hana", "はじめまして", ...(themeKey === "editorial" ? ["PROFILE"] : [])];

  it.each(THEME_KEYS)("%s は指定した色を表示名と紹介文（と見出し）にだけ付ける", async (themeKey) => {
    await seed(profile("#ffe14d"), { themeKey, settings: {} });
    expect(styled(await (await get()).text())).toEqual(Object.fromEntries(textsOf(themeKey).map((t) => [t, "color:#ffe14d"])));
  });

  it.each(THEME_KEYS)("%s は指定がなければ文字の style を出さない", async (themeKey) => {
    await seed(profile(), { themeKey, settings: {} });
    expect(styled(await (await get()).text())).toEqual({});
  });

  // The shadow over a background image is dark, so a dark text color drops it.
  it.each([
    ["#1f4e79", "color:#1f4e79;text-shadow:none"],
    ["#ffffff", "color:#ffffff"],
  ])("背景画像の上でも %s を使う", async (color, style) => {
    await seed(profile(color), { themeKey: "soft", settings: { background: { key: `backgrounds/${crypto.randomUUID()}.png`, dim: 30 } } });
    expect(styled(await (await get()).text())).toMatchObject({ Hana: style, はじめまして: style });
  });
});

describe("OGP", () => {
  it("title / description / og / twitter の meta を出す", async () => {
    await seed(full);
    const html = await (await get()).text();
    expect(html).toContain("<title>Hana</title>");
    expect(html).toContain('<meta name="description" content="はじめまして"/>');
    expect(html).toContain('<meta property="og:title" content="Hana"/>');
    expect(html).toContain('<meta property="og:description" content="はじめまして"/>');
    expect(html).toContain('<meta property="og:image" content="http://example.com/media/avatars/a%20b.png"/>');
    expect(html).toContain('<meta property="og:url" content="http://example.com/"/>');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
  });

  it("アバターがなければ og:image を出さない", async () => {
    await seed([{ type: "profile", avatarKey: null, displayName: "Hana", bio: "x" }]);
    const html = await (await get()).text();
    expect(html).not.toContain("og:image");
    expect(html).toContain('content="summary"');
  });
});

describe("cache", () => {
  it("60 秒キャッシュし、purge すると作り直す", async () => {
    await seed(full);
    await get().then((r) => r.text());
    await env.DB.exec("UPDATE pages SET title = 'x', sections = '[]'");
    const cached = await (await get()).text();
    expect(cached).toContain("Hana");
    await purgePublicPage(URL_);
    const fresh = await (await get()).text();
    expect(fresh).not.toContain("Hana");
  });

  it("クエリ文字列違いは同じキーを使う", async () => {
    await seed(full);
    await get().then((r) => r.text());
    await env.DB.exec("UPDATE pages SET sections = '[]'");
    const res = await exports.default.fetch(`${URL_}?utm=1`);
    expect(await res.text()).toContain("Hana");
  });
});

describe("表示期間", () => {
  const page: Section[] = [
    {
      type: "blocks",
      blocks: [
        { kind: "link", id: "always", label: "ブログ", url: "https://example.com/blog" },
        { kind: "link", id: "soon", label: "先行予約", url: "https://example.com/presale", showFrom: "2027-01-10T20:00" },
        { kind: "link", id: "until", label: "受付中", url: "https://example.com/entry", showUntil: "2027-01-10T20:00" },
      ],
    },
  ];
  // 20:00 in Tokyo, the time zone of a new studio.
  const SWITCH = Date.parse("2027-01-10T11:00:00Z");
  const cacheControl = async () =>
    (await (caches as CacheStorage & { default: Cache }).default.match(URL_))?.headers.get("Cache-Control");
  const html = async () => (await get()).text();
  const data = () => exports.default.fetch(`${URL_}_root.data`);
  // The stored copy is written after the response, so purging before it lands would leave it there.
  const dropCache = async () => {
    await vi.waitFor(async () => expect(await cacheControl()).toBeDefined());
    await purgePublicPage(URL_);
  };

  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());

  it("期間外のブロックは HTML にも _root.data にも出ず、期間の値も出ない", async () => {
    await seed(page);
    vi.setSystemTime(SWITCH - 1);
    for (const body of [await html(), await (await data()).text()]) {
      expect(body).toContain("https://example.com/entry");
      expect(body).not.toContain("先行予約");
      expect(body).not.toContain("https://example.com/presale");
      expect(body).not.toContain("showFrom");
      expect(body).not.toContain("showUntil");
      expect(body).not.toContain("2027-01-10T20:00");
    }

    // Less than a second before the switch, so nothing was stored.
    vi.setSystemTime(SWITCH);
    for (const body of [await html(), await (await data()).text()]) {
      expect(body).toContain("先行予約");
      expect(body).not.toContain("受付中");
      expect(body).not.toContain("https://example.com/entry");
    }
  });

  it("スタジオのタイムゾーンで切り替える", async () => {
    await seed(page);
    await env.DB.exec("UPDATE studios SET timezone = 'America/New_York'");
    vi.setSystemTime(SWITCH);
    expect(await html()).not.toContain("先行予約");
    // 20:00 in New York.
    vi.setSystemTime(Date.parse("2027-01-11T01:00:00Z"));
    await dropCache();
    expect(await html()).toContain("先行予約");
  });

  it.each([
    [SWITCH - 3_600_000, 60],
    [SWITCH - 12_500, 12],
  ])("キャッシュは次の切り替わりを越えない（%i）", async (now, seconds) => {
    await seed(page);
    vi.setSystemTime(now);
    const res = await get();
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    await res.text();
    await vi.waitFor(async () => expect(await cacheControl()).toBe(`public, max-age=${seconds}`));
  });

  it("切り替わりまで 1 秒を切ったら保存せず、次の表示は切り替わる", async () => {
    await seed(page);
    vi.setSystemTime(SWITCH - 500);
    expect(await html()).toContain("受付中");
    vi.setSystemTime(SWITCH);
    expect(await html()).toContain("先行予約");
  });

  it("_root.data もブラウザには毎回確かめさせる", async () => {
    await seed(page);
    expect((await data()).headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  });
});
