import { describe, expect, it } from "vitest";
import type { Section } from "../src/domain/section";
import { ClickTarget, clickRows, epochHour, firstHour, summarize, type HourlyCount } from "../src/domain/stats";

const at = (iso: string) => epochHour(Date.parse(iso));
const view = (iso: string, count: number): HourlyCount => ({ hour: at(iso), kind: "view", target: "", source: "direct", device: "mobile", count });
const click = (iso: string, target: string, count: number): HourlyCount => ({ hour: at(iso), kind: "click", target, source: "", device: "", count });

describe("ClickTarget", () => {
  it.each(["link:link-1", "link:1", `link:${crypto.randomUUID()}`, "sns:x", "sns:line"])("%s を受け付ける", (target) => {
    expect(ClickTarget.parse(target)).toBe(target);
  });

  it.each(["", "link:", "sns:", "sns:facebook", "view", "link:a b", "link:<script>", `link:${"a".repeat(65)}`, "link:a\n", "xlink:a", "sns:x "])(
    "%j を拒む",
    (target) => {
      expect(ClickTarget.safeParse(target).success).toBe(false);
    },
  );
});

describe("summarize", () => {
  // 2026-12-26 12:00 in Tokyo.
  const now = Date.parse("2026-12-26T03:00:00Z");

  it("スタジオの時刻で日を区切る", () => {
    const rows = [
      view("2026-12-25T14:00:00Z", 1), // 23:00 on the 25th in Tokyo
      view("2026-12-25T15:00:00Z", 2), // 00:00 on the 26th
    ];
    const tokyo = summarize(rows, { now, timeZone: "Asia/Tokyo", days: 2 });
    expect(tokyo.daily).toEqual([
      { date: "2026-12-25", views: 1 },
      { date: "2026-12-26", views: 2 },
    ]);
    const utc = summarize(rows, { now, timeZone: "UTC", days: 2 });
    expect(utc.daily).toEqual([
      { date: "2026-12-25", views: 3 },
      { date: "2026-12-26", views: 0 },
    ]);
  });

  it("0 件の日も並べ、期間より前の分は数えない", () => {
    const rows = [
      view("2026-12-19T14:00:00Z", 100), // the 19th: one day too old
      view("2026-12-19T15:00:00Z", 4), // the 20th: the oldest day
      click("2026-12-19T14:00:00Z", "link:a", 100),
      click("2026-12-21T00:00:00Z", "link:a", 2),
      click("2026-12-26T00:00:00Z", "link:a", 3),
      click("2026-12-26T00:00:00Z", "sns:x", 1),
    ];
    const summary = summarize(rows, { now, timeZone: "Asia/Tokyo", days: 7 });
    expect(summary.daily.map((d) => d.date)).toEqual([20, 21, 22, 23, 24, 25, 26].map((d) => `2026-12-${d}`));
    expect(summary.daily.map((d) => d.views)).toEqual([4, 0, 0, 0, 0, 0, 0]);
    expect(summary.views).toBe(4);
    expect(summary.clicks).toBe(6);
    expect(Object.fromEntries(summary.clicksByTarget)).toEqual({ "link:a": 5, "sns:x": 1 });
  });

  it("夏時間の切り替わりでも日が抜けたり重なったりしない", () => {
    const summary = summarize([], { now: Date.parse("2026-03-09T04:30:00Z"), timeZone: "America/New_York", days: 3 });
    expect(summary.daily.map((d) => d.date)).toEqual(["2026-03-07", "2026-03-08", "2026-03-09"]);
  });

  it.each(["Pacific/Kiritimati", "Etc/GMT+12", "Asia/Tokyo"])("%s の最古の日の最初の時間も firstHour 以降にある", (timeZone) => {
    const { daily } = summarize([], { now, timeZone, days: 30 });
    const hour = firstHour(now, 30);
    // The hour before the query range must already be older than the oldest day.
    expect(summarize([{ hour: hour - 1, kind: "view", target: "", source: "direct", device: "mobile", count: 1 }], { now, timeZone, days: 30 }).views).toBe(0);
    expect(daily).toHaveLength(30);
  });
});

describe("clickRows", () => {
  const sections: Section[] = [
    {
      type: "blocks",
      blocks: [
        { kind: "heading", id: "h", text: "読みもの" },
        { kind: "link", id: "a", label: "ブログ", url: "https://example.com/a" },
        { kind: "text", id: "t", text: "お店はこちら" },
        { kind: "link", id: "b", label: "ショップ", url: "https://example.com/b" },
      ],
    },
    {
      type: "sns",
      accounts: [
        { platform: "x", url: "https://x.com/one" },
        { platform: "x", url: "https://x.com/two" },
      ],
    },
  ];

  it("今ある項目をページの順に並べ、消えた項目は 1 行にまとめる", () => {
    const counts = new Map([["link:b", 2], ["sns:x", 1], ["link:gone", 3], ["sns:line", 4]]);
    expect(clickRows(counts, sections, (p) => p.toUpperCase()).map((r) => [r.label, r.clicks])).toEqual([
      ["ブログ", 0],
      ["ショップ", 2],
      ["X", 1],
      ["削除したリンク", 7],
    ]);
  });

  it("消えた項目のクリックがなければその行を出さない", () => {
    expect(clickRows(new Map(), sections, (p) => p).map((r) => r.label)).toEqual(["ブログ", "ショップ", "x"]);
  });
});
