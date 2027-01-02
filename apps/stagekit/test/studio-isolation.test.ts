import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import perStudioSql from "../migrations/0012_per_studio_stats_and_feeds.sql?raw";
import feedsSql from "../migrations/0011_feeds.sql?raw";
import {
  claimFeedCheck,
  createDb,
  createPage,
  createStudio,
  getDailyCounts,
  getFeeds,
  saveHome,
  savePageSections,
  updateFeed,
  type FeedRecord,
} from "../src/db/repo";
import { epochHour } from "../src/domain/hour";
import type { Section } from "../src/domain/section";
import { DEFAULT_THEME } from "../src/domain/theme";
import { get, resetDb } from "./helpers";
import { UA } from "./user-agents";

const db = createDb(env.DB);
const URL_ = "https://blog.example/";

const sections: Section[] = [{ type: "blocks", blocks: [{ kind: "feed", id: "f", url: URL_, count: 3 }] }];
const feed = (title: string): FeedRecord => ({
  url: URL_,
  feedUrl: `${URL_}feed`,
  items: [{ title, url: `${URL_}${title}` }],
  checkedAt: 1,
});
const titles = async (studioId: string) => (await getFeeds(db, studioId)).map(({ items }) => items[0]!.title);

const newStudio = async (handle: string) => {
  const { id } = await createStudio(db, { handle, name: handle });
  await createPage(db, id, { title: handle, sections: [] });
  return id;
};

beforeEach(resetDb);

describe("2 つのスタジオが同じフィードを使うとき", () => {
  let a: string;
  let b: string;
  beforeEach(async () => {
    [a, b] = [await newStudio("a"), await newStudio("b")];
    await saveHome(db, a, { sections, theme: DEFAULT_THEME, feeds: [feed("one")] });
    await saveHome(db, b, { sections, theme: DEFAULT_THEME, feeds: [feed("two")] });
  });

  it("それぞれの記事を持つ", async () => {
    expect([await titles(a), await titles(b)]).toEqual([["one"], ["two"]]);
  });

  it.each([
    ["保存", () => saveHome(db, a, { sections: [], theme: DEFAULT_THEME })],
    ["ブロックの削除", () => savePageSections(db, a, "", [])],
  ])("片方が%sでフィードを使わなくなっても、もう片方の記事は残る", async (_, remove) => {
    await remove();
    expect([await titles(a), await titles(b)]).toEqual([[], ["two"]]);
  });

  it("片方の更新は、もう片方の記事も確認時刻も変えない", async () => {
    expect(await claimFeedCheck(db, a, feed("one"))).toBe(true);
    await updateFeed(db, a, URL_, feed("new"));
    expect([await titles(a), await titles(b)]).toEqual([["new"], ["two"]]);
    expect(await claimFeedCheck(db, b, feed("two"))).toBe(true);
  });
});

describe("集計", () => {
  it("自分のスタジオの分だけを数え、全期間も自分の最初の記録から始まる", async () => {
    const [a, b] = [await newStudio("a"), await newStudio("b")];
    const hour = epochHour(Date.now());
    const store = (studioId: string, at: number, count: number) =>
      env.DB.prepare("INSERT INTO page_stats (studio_id, hour, kind, count) VALUES (?, ?, 'view', ?)").bind(studioId, at, count).run();
    await store(a, hour, 3);
    await store(b, hour, 5);
    await store(b, hour - 400 * 24, 7);
    const views = async (studioId: string) => (await getDailyCounts(db, studioId, "all")).rows.map(({ count }) => count);
    expect([await views(a), await views(b)]).toEqual([[3], [7, 5]]);
    expect((await getDailyCounts(db, a, "all")).days.length).toBeLessThan((await getDailyCounts(db, b, "all")).days.length);
  });

  it("スタジオが無い間の閲覧は、エラーにせず、何も残さない", async () => {
    const error = vi.spyOn(console, "error");
    expect((await get("/", { "user-agent": UA.safariIos })).status).toBe(200);
    const id = await newStudio("a");
    await get("/", { "user-agent": UA.safariIos });
    const stored = () => env.DB.prepare("SELECT studio_id, SUM(count) AS count FROM page_stats GROUP BY 1").all();
    await vi.waitFor(async () => expect((await stored()).results).toEqual([{ studio_id: id, count: 1 }]));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("スタジオごとの集計とフィードへの移行 (0012)", () => {
  const run = (sql: string) => env.DB.batch(sql.split("--> statement-breakpoint").map((s) => env.DB.prepare(s)));
  const before = async () => {
    await run(`DROP TABLE page_stats;--> statement-breakpoint
      DROP TABLE feeds;--> statement-breakpoint
      CREATE TABLE page_stats (hour integer NOT NULL, kind text NOT NULL, target text DEFAULT '' NOT NULL, source text DEFAULT '' NOT NULL,
        device text DEFAULT '' NOT NULL, count integer DEFAULT 0 NOT NULL, PRIMARY KEY(hour, kind, target, source, device));--> statement-breakpoint
      ${feedsSql}`);
    await run(`INSERT INTO page_stats VALUES (10, 'view', '', 'x', 'mobile', 4), (10, 'click', 'link:a', '', '', 2), (11, 'view', '', '', '', 9);--> statement-breakpoint
      INSERT INTO feeds VALUES ('${URL_}', '${URL_}feed', '[]', 5)`);
  };
  const rows = async (table: string) => (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY 2, 3`).all()).results;

  it("今の行をすべて、今のスタジオに付ける", async () => {
    const studio_id = await newStudio("a");
    await before();
    await run(perStudioSql);
    expect(await rows("page_stats")).toEqual([
      { studio_id, hour: 10, kind: "click", target: "link:a", source: "", device: "", count: 2 },
      { studio_id, hour: 10, kind: "view", target: "", source: "x", device: "mobile", count: 4 },
      { studio_id, hour: 11, kind: "view", target: "", source: "", device: "", count: 9 },
    ]);
    expect(await rows("feeds")).toEqual([{ studio_id, url: URL_, feed_url: `${URL_}feed`, items: "[]", checked_at: 5 }]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM pages").first<{ n: number }>())!.n).toBe(1);
  });

  it("スタジオが無ければ、行を捨てて終わる", async () => {
    await before();
    await run(perStudioSql);
    expect([await rows("page_stats"), await rows("feeds")]).toEqual([[], []]);
  });
});
