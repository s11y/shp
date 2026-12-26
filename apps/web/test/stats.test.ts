import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, createPage, createStudio, saveThemeSettings } from "../src/db/repo";
import type { Section } from "../src/domain/section";
import { ClickTarget } from "../src/domain/stats";
import { base, resetDb } from "./helpers";
import { UA } from "./user-agents";

const db = createDb(env.DB);

const sections: Section[] = [
  { type: "profile", avatarKey: null, displayName: "Hana", bio: "" },
  {
    type: "links",
    items: [
      { id: "blog", label: "ブログ", url: "https://example.com/blog" },
      { id: "shop", label: "ショップ", url: "https://example.com/shop", openInBrowser: true },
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

  it.each(["soft", "editorial", "pop"] as const)("%s のリンクと SNS は記録できる data-stat を持ち、href は変わらない", async (themeKey) => {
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
