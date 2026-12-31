import { describe, expect, it } from "vitest";
import type { Section } from "../src/domain/section";
import { toCsv } from "../src/domain/csv";
import { epochHour } from "../src/domain/hour";
import { localDays } from "../src/domain/period";
import { ClickTarget, clickRows, monthly } from "../src/domain/stats";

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

describe("localDays", () => {
  const at = (iso: string) => epochHour(Date.parse(iso));
  // 2026-12-26 12:00 in Tokyo.
  const now = Date.parse("2026-12-26T03:00:00Z");

  it("スタジオの時刻で日を区切る", () => {
    expect(localDays(7, { now, timeZone: "Asia/Tokyo", oldestHour: null }).slice(-2)).toEqual([
      { date: "2026-12-25", start: at("2026-12-24T15:00:00Z"), end: at("2026-12-25T15:00:00Z") },
      { date: "2026-12-26", start: at("2026-12-25T15:00:00Z"), end: at("2026-12-26T15:00:00Z") },
    ]);
  });

  it("夏時間の切り替わりは 23 時間と 25 時間の日になり、日は抜けない", () => {
    const days = localDays(365, { now, timeZone: "America/New_York", oldestHour: null });
    const hours = Object.fromEntries(days.map((day) => [day.date, day.end - day.start]));
    expect(days).toHaveLength(365);
    expect(hours["2026-03-08"]).toBe(23);
    expect(hours["2026-11-01"]).toBe(25);
    expect(Object.values(hours).filter((n) => n !== 24)).toHaveLength(2);
  });

  it.each(["Pacific/Kiritimati", "Etc/GMT+12", "Asia/Kolkata", "Africa/Cairo", "Asia/Tokyo"])("%s でも、日は隙間なく今まで続く", (timeZone) => {
    const days = localDays(365, { now, timeZone, oldestHour: null });
    expect(days).toHaveLength(365);
    expect(new Set(days.map((day) => day.date)).size).toBe(365);
    expect(days.slice(1).every((day, i) => day.start === days[i]!.end)).toBe(true);
    expect(days.at(-1)!.start).toBeLessThanOrEqual(epochHour(now));
    expect(days.at(-1)!.end).toBeGreaterThan(epochHour(now));
  });

  it("全期間は最初の記録の日から始まり、記録が浅いか無いときは 7 日分になる", () => {
    const all = (oldestHour: number | null) => localDays("all", { now, timeZone: "Asia/Tokyo", oldestHour });
    expect(all(at("2024-02-28T15:00:00Z"))[0]!.date).toBe("2024-02-29");
    expect(all(at("2026-12-25T00:00:00Z")).map((day) => day.date)).toHaveLength(7);
    expect(all(null)).toHaveLength(7);
  });
});

describe("monthly", () => {
  it("月ごとに足し、閲覧のない月も残す", () => {
    const daily = [["2025-12-30", 1], ["2025-12-31", 2], ["2026-01-01", 0], ["2026-02-01", 5]].map(([date, views]) => ({ date: String(date), views: Number(views) }));
    expect(monthly(daily)).toEqual([
      { month: "2025-12", views: 3 },
      { month: "2026-01", views: 0 },
      { month: "2026-02", views: 5 },
    ]);
  });
});

describe("toCsv", () => {
  it("区切り文字を含む値を囲み、数式になる文字列は文字として渡す", () => {
    expect(toCsv([["a,b", 'say "hi"', "1\n2"], ["=HYPERLINK(1)", "+1", "@x", "-1", -1]])).toBe('\uFEFF"a,b","say ""hi""","1\n2"\r\n\'=HYPERLINK(1),\'+1,\'@x,\'-1,-1\r\n');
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
