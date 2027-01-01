import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, createPage, createStudio, saveThemeSettings } from "../src/db/repo";
import type { Section } from "../src/domain/section";
import { ClickTarget } from "../src/domain/stats";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { UA } from "./user-agents";
import { THEME_KEYS } from "../src/domain/theme";

const db = createDb(env.DB);

const sections: Section[] = [
  { type: "profile", avatarKey: null, displayName: "Hana", bio: "" },
  {
    type: "blocks",
    blocks: [
      { kind: "heading", id: "news", text: "お知らせ" },
      { kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog" },
      { kind: "link", id: "shop", label: "ショップ", url: "https://example.com/shop", openInBrowser: true },
    ],
  },
  { type: "sns", accounts: [{ platform: "x", url: "https://x.com/hana" }] },
];

const visit = (headers: Record<string, string> = {}, method = "GET") =>
  exports.default.fetch(`${base}/`, { method, headers: { "user-agent": UA.safariIos, ...headers } });

const click = (body: string, userAgent = UA.safariIos) =>
  exports.default.fetch(`${base}/api/click`, { method: "POST", headers: { "user-agent": userAgent }, body });

// Totals over all hours, so a test run across the top of an hour reads the same.
const counted = async () =>
  (await env.DB.prepare("SELECT kind, target, SUM(count) AS count FROM page_stats GROUP BY kind, target ORDER BY kind, target").all()).results;

// Counting happens after the response. Writes run in order, so once a later hit shows up,
// every earlier one that was going to be stored is stored too.
const expectCounted = (rows: { kind: string; target: string; count: number }[]) =>
  vi.waitFor(async () => expect(await counted()).toEqual(rows));

const views = (count: number) => ({ kind: "view", target: "", count });
const clicks = (target: string, count: number) => ({ kind: "click", target, count });

let studioId: string;

beforeEach(async () => {
  await resetDb();
  studioId = (await createStudio(db, { handle: "demo", name: "Demo Studio" })).id;
  await createPage(db, studioId, { title: "Demo Page", sections });
});

describe("閲覧の記録", () => {
  it("エッジキャッシュから返した分も数える", async () => {
    await (await visit()).text();
    await env.DB.exec("UPDATE pages SET sections = '[]'");
    // Still the old page, so this one came from the cache.
    expect(await (await visit()).text()).toContain("ブログ");
    await expectCounted([views(2)]);
  });

  it.each([
    ["ボット", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }, "GET"],
    ["リンクの展開", { "user-agent": UA.twitterBot }, "GET"],
    ["Sec-Purpose の先読み", { "sec-purpose": "prefetch;prerender" }, "GET"],
    ["Purpose の先読み", { purpose: "prefetch" }, "GET"],
    ["HEAD", {}, "HEAD"],
  ])("%s は数えない", async (_, headers: Record<string, string>, method) => {
    expect((await visit(headers, method)).status).toBe(200);
    await visit();
    await expectCounted([views(1)]);
  });

  it("流入元と端末ごとに数え、URL や User-Agent は残さない", async () => {
    await visit({ referer: "https://l.instagram.com/?u=secret" });
    await visit({ "user-agent": UA.chromeDesktop, referer: "https://blog.example/private?token=1" });
    await visit({ "user-agent": UA.chromeDesktop, referer: "https://blog.example/other" });
    await exports.default.fetch(`${base}/?utm_source=line`, { headers: { "user-agent": UA.safariIos } });
    const stored = async () => (await env.DB.prepare("SELECT target, source, device, SUM(count) AS count FROM page_stats GROUP BY target, source, device ORDER BY source").all()).results;
    await vi.waitFor(async () =>
      expect(await stored()).toEqual([
        { target: "", source: "instagram", device: "mobile", count: 1 },
        { target: "", source: "line", device: "mobile", count: 1 },
        { target: "", source: "other", device: "desktop", count: 2 },
      ]),
    );
  });

  it("記録に失敗してもページは返る", async () => {
    await env.DB.exec("ALTER TABLE page_stats RENAME TO page_stats_off");
    try {
      const res = await visit();
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("ブログ");
      expect((await click("link:blog")).status).toBe(204);
    } finally {
      await env.DB.exec("ALTER TABLE page_stats_off RENAME TO page_stats");
    }
  });
});

describe("クリックの記録", () => {
  it("同じ対象は件数が増える", async () => {
    for (const target of ["link:blog", "sns:x", "link:blog"]) expect((await click(target)).status).toBe(204);
    await expectCounted([clicks("link:blog", 2), clicks("sns:x", 1)]);
  });

  it.each(["", "link:", "sns:facebook", "https://example.com/blog", `link:${"a".repeat(65)}`])("%j は 400 で何も記録しない", async (body) => {
    expect((await click(body)).status).toBe(400);
    await click("link:blog");
    await expectCounted([clicks("link:blog", 1)]);
  });

  it("ボットは数えない", async () => {
    await click("link:blog", UA.twitterBot);
    await click("sns:x");
    await expectCounted([clicks("sns:x", 1)]);
  });

  it.each(THEME_KEYS)("%s のリンクと SNS は記録できる data-stat を持ち、href は変わらない", async (themeKey) => {
    await saveThemeSettings(db, studioId, { themeKey, settings: {} });
    const html = await (await visit({ "user-agent": UA.lineIos })).text();
    const anchors = [...html.matchAll(/<a [^>]*data-stat="([^"]*)"[^>]*>/g)].map(([tag, target]) => [
      ClickTarget.parse(target),
      tag.match(/href="([^"]*)"/)![1],
    ]);
    expect(anchors).toEqual([
      ["link:blog", "https://example.com/blog"],
      ["link:shop", "https://example.com/shop?openExternalBrowser=1"],
      ["sns:x", "https://x.com/hana"],
    ]);
  });
});

describe("管理画面のアクセス", () => {
  const HOUR = 3_600_000;
  const store = (daysAgo: number, kind: "view" | "click", target: string, count: number, { source = "", device = "" } = {}) =>
    env.DB.prepare("INSERT INTO page_stats (studio_id, hour, kind, target, source, device, count) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(studioId, Math.floor((Date.now() - daysAgo * 24 * HOUR) / HOUR), kind, target, source, device, count)
      .run();

  const admin = async (query = "") => {
    const res = await get(`/admin/stats${query}`, await identityHeaders("member"));
    expect(res.status).toBe(200);
    return res.text();
  };
  const totals = (html: string) =>
    Object.fromEntries([...html.matchAll(/<dt[^>]*>([^<]*)<\/dt><dd[^>]*>([^<]*)<\/dd>/g)].map(([, label, value]) => [label, value]));
  const linkRows = (html: string, card = "h-links") => [...html.slice(html.indexOf(`aria-labelledby="${card}"`)).split("</section>")[0]!.matchAll(/<th scope="row"[^>]*>([^<]*)<\/th><td[^>]*>([^<]*)<\/td>/g)].map(([, label, value]) => [label, value]);
  const dailyViews = (html: string) => [...html.matchAll(/<li>\d+\/\d+ ([\d,]+)回<\/li>/g)].map(([, value]) => value);

  it("閲覧数とクリック数を今のリンク名と SNS 名で出し、消えたリンクは 1 行にまとめる", async () => {
    await store(0, "view", "", 1234);
    await store(10, "view", "", 5);
    await store(40, "view", "", 999);
    await store(0, "click", "link:shop", 3);
    await store(10, "click", "sns:x", 2);
    await store(0, "click", "link:removed", 4);
    await store(0, "click", "sns:line", 1);

    const month = await admin();
    expect(totals(month)).toEqual({ 閲覧数: "1,239", クリック数: "10" });
    expect(linkRows(month)).toEqual([
      ["ブログ", "0"],
      ["ショップ", "3"],
      ["X", "2"],
      ["削除したリンク", "5"],
    ]);
    expect(dailyViews(month)).toHaveLength(30);
    // Oldest first.
    expect(dailyViews(month).at(-1)).toBe("1,234");
    expect(dailyViews(month).at(-11)).toBe("5");

    const week = await admin("?days=7");
    expect(totals(week)).toEqual({ 閲覧数: "1,234", クリック数: "8" });
    expect(dailyViews(week)).toHaveLength(7);
  });

  it("閲覧の流入元と端末を多い順に出し、記録を始める前の分は最後に置く", async () => {
    await store(1, "view", "", 100);
    await store(40, "view", "", 7, { source: "tiktok", device: "tablet" });
    await store(0, "view", "", 2, { source: "x", device: "desktop" });
    await store(1, "view", "", 2, { source: "x", device: "mobile" });
    await store(0, "view", "", 3, { source: "direct", device: "mobile" });
    const html = await admin();
    expect(totals(html)["閲覧数"]).toBe("107");
    expect(linkRows(html, "h-sources")).toEqual([["X", "4"], ["直接・不明", "3"], ["記録を始める前", "100"]]);
    expect(linkRows(html, "h-devices")).toEqual([["スマートフォン", "5"], ["パソコン", "2"], ["記録を始める前", "100"]]);
  });

  it("記録がなければ 0 を出す", async () => {
    const html = await admin();
    expect(totals(html)).toEqual({ 閲覧数: "0", クリック数: "0" });
    expect(linkRows(html)).toEqual([
      ["ブログ", "0"],
      ["ショップ", "0"],
      ["X", "0"],
    ]);
  });

  it("期間を選ぶと、その期間だけを数える。1 年より長い全期間は月ごとに出す", async () => {
    await store(0, "view", "", 1);
    await store(60, "view", "", 10);
    await store(200, "view", "", 100);
    await store(800, "view", "", 1000);
    const viewsIn = async (query: string) => totals(await admin(query))["閲覧数"];
    expect(await viewsIn("?days=7")).toBe("1");
    expect(await viewsIn("?days=90")).toBe("11");
    expect(await viewsIn("?days=365")).toBe("111");
    expect(await viewsIn("?days=all")).toBe("1,111");
    // An unknown period is the default one.
    expect(await viewsIn("?days=31")).toBe("1");
    expect(dailyViews(await admin("?days=365"))).toHaveLength(365);
    const all = await admin("?days=all");
    expect(all).toContain("月ごとの閲覧数");
    const months = [...all.matchAll(/<li>\d{4}\/\d+ ([\d,]+)回<\/li>/g)].map(([, value]) => value);
    expect(months.length).toBeGreaterThanOrEqual(27);
    expect(months[0]).toBe("1,000");
    expect(months.at(-1)).toBe("1");
  });

  it("日の境目は、スタジオの時刻で決まる", async () => {
    await env.DB.prepare("UPDATE studios SET timezone = 'Asia/Tokyo'").run();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(Date.now());
    const midnight = Date.parse(`${today}T00:00:00+09:00`);
    const at = (ms: number, count: number) => env.DB.prepare("INSERT INTO page_stats (studio_id, hour, kind, count) VALUES (?, ?, 'view', ?)").bind(studioId, ms / HOUR, count).run();
    await at(midnight, 2);
    await at(midnight - HOUR, 3);
    await at(midnight - 6 * 24 * HOUR, 5);
    await at(midnight - 6 * 24 * HOUR - HOUR, 7);
    expect(dailyViews(await admin("?days=7"))).toEqual(["5", "0", "0", "0", "0", "3", "2"]);
  });

  it("選んだ期間を CSV で書き出す", async () => {
    await store(0, "view", "", 3, { source: "x", device: "mobile" });
    await store(1, "view", "", 100);
    await store(0, "click", "link:shop", 2);
    await store(0, "click", "link:gone", 1);
    await store(0, "click", "sns:line", 4);
    await store(40, "view", "", 9);
    const res = await get("/admin/stats.csv?days=7", await identityHeaders("member"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="stagekit_\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d\.csv"$/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(bytes).trimEnd().split("\r\n");
    expect(lines[0]).toBe("日付,種類,リンク,流入元,端末,件数");
    expect(lines.slice(1).map((line) => line.slice(line.indexOf(",") + 1))).toEqual([
      "閲覧,,記録を始める前,記録を始める前,100",
      "閲覧,,X,スマートフォン,3",
      "クリック,ショップ,,,2",
      "クリック,削除したリンク,,,5",
    ]);
  });

  it("本人情報が無ければ見られない", async () => {
    await store(0, "view", "", 1);
    expect((await get("/admin/stats")).status).toBe(401);
    expect((await get("/admin/stats.data")).status).toBe(401);
    expect((await get("/admin/stats.csv")).status).toBe(401);
  });
});
