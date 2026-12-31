import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, createPage, createStudio, getTracking } from "../src/db/repo";
import type { Section } from "../src/domain/section";
import { withUtm, type Utm } from "../src/domain/tracking";
import { get, identityHeaders, post, resetDb } from "./helpers";
import { UA } from "./user-agents";

const db = createDb(env.DB);
const image = { key: "blocks/00000000-0000-0000-0000-000000000000.png" };

const sections: Section[] = [
  {
    type: "blocks",
    blocks: [
      { kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog", openInBrowser: true },
      { kind: "slides", id: "s", slides: [{ id: "s1", image, url: "https://example.com/slide" }] },
      { kind: "gallery", id: "g", slides: [{ id: "g1", image, url: "https://example.com/photo" }] },
    ],
  },
  { type: "sns", accounts: [{ platform: "x", url: "https://x.com/hana" }] },
];

let studioId: string;

beforeEach(async () => {
  await resetDb();
  studioId = (await createStudio(db, { handle: "demo", name: "Demo Studio" })).id;
  await createPage(db, studioId, { title: "Demo Page", sections });
});

const save = async (fields: Record<string, string>) => post("/admin/tracking", fields, await identityHeaders());
const page = async (userAgent: string = UA.safariIos) => (await get("/", { "user-agent": userAgent })).text();

describe("UTM", () => {
  const tagged = (url: string, utm: Utm = { source: "hana", medium: "social" }) => {
    const [section] = withUtm([{ type: "blocks", blocks: [{ kind: "link", id: "a", label: "a", url }] }], utm);
    return section?.type === "blocks" && section.blocks[0]?.kind === "link" ? section.blocks[0].url : null;
  };

  it.each([
    ["https://example.com", "https://example.com?utm_source=hana&utm_medium=social"],
    ["https://example.com/a?q=%E3%81%82+b#top", "https://example.com/a?q=%E3%81%82+b&utm_source=hana&utm_medium=social#top"],
    ["https://example.com/?", "https://example.com/?utm_source=hana&utm_medium=social"],
    ["https://example.com/?utm_campaign=mine", "https://example.com/?utm_campaign=mine"],
    ["mailto:hana@example.com", "mailto:hana@example.com"],
    ["tel:0312345678", "tel:0312345678"],
  ])("%s は %s になる", (url, expected) => expect(tagged(url)).toBe(expected));

  it("値をエンコードする", () =>
    expect(tagged("https://example.com/", { source: "a&b", medium: "social", campaign: "夏 セール" })).toBe(
      `https://example.com/?utm_source=a%26b&utm_medium=social&utm_campaign=${encodeURIComponent("夏 セール")}`,
    ));
});

describe("公開ページ", () => {
  it("最初は何も計測せず、リンクもそのまま", async () => {
    const html = await page();
    expect(html).not.toMatch(/googletagmanager|fbevents|utm_/);
    expect(html).toContain('href="https://example.com/blog"');
  });

  it("保存するとすぐ計測タグが入り、空にすると消える", async () => {
    await page();
    expect((await save({ googleAnalyticsId: " g-abc123xyz9 ", metaPixelId: "123456789012345" })).status).toBe(200);
    const html = await page();
    expect(html).toContain("https://www.googletagmanager.com/gtag/js?id=G-ABC123XYZ9");
    expect(html).toContain('gtag("config","G-ABC123XYZ9")');
    expect(html).toContain('fbq("init","123456789012345")');
    await save({ googleAnalyticsId: "", metaPixelId: "" });
    expect(await page()).not.toMatch(/googletagmanager|fbevents/);
  });

  it("リンク、スライド、写真に UTM を付け、SNS には付けない", async () => {
    await save({ utm: "on", "utm.source": "hana", "utm.medium": "social" });
    const html = await page();
    for (const path of ["blog", "slide", "photo"]) expect(html).toContain(`href="https://example.com/${path}?utm_source=hana&amp;utm_medium=social"`);
    expect(html).toContain('href="https://x.com/hana"');
  });

  it("アプリ内ブラウザから開くリンクにも UTM が残る", async () => {
    await save({ utm: "on", "utm.source": "hana", "utm.medium": "social" });
    expect(await page(UA.lineIos)).toContain('href="https://example.com/blog?utm_source=hana&amp;utm_medium=social&amp;openExternalBrowser=1"');
  });
});

describe("設定の保存", () => {
  it.each([
    [{ googleAnalyticsId: "UA-12345-1" }, "G- で始まる測定 ID"],
    [{ googleAnalyticsId: 'G-ABCD");alert(1)//' }, "G- で始まる測定 ID"],
    [{ metaPixelId: "12345</script>" }, "数字だけで入力"],
    [{ utm: "on", "utm.source": "", "utm.medium": "social" }, "参照元を入力してください"],
  ])("%o は保存しない", async (fields, message) => {
    expect(await (await save(fields as Record<string, string>)).text()).toContain(message);
    expect(await getTracking(db, studioId)).toEqual({});
  });

  it("ログインしていなければ 401", async () => {
    expect((await get("/admin/tracking")).status).toBe(401);
    expect((await post("/admin/tracking", { metaPixelId: "123456789012345" })).status).toBe(401);
  });
});
