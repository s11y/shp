import { describe, expect, it } from "vitest";
import { blockState, secondsUntilChange, shownSections, timeZoneName, wallClock } from "../src/domain/schedule";
import { Sections, type Section } from "../src/domain/section";

const TOKYO = "Asia/Tokyo";
const at = (iso: string) => Date.parse(iso);
const heading = (period: { showFrom?: string; showUntil?: string }) => ({ kind: "heading" as const, id: "h", text: "お知らせ", ...period });
const page = (...blocks: ReturnType<typeof heading>[]): Section[] => [{ type: "blocks", blocks }];
const errorsFor = (period: object) => {
  const parsed = Sections.safeParse([{ type: "blocks", blocks: [{ kind: "heading", id: "h", text: "x", ...period }] }]);
  return parsed.success ? [] : parsed.error.issues.map((issue) => [issue.path.at(-1), issue.message]);
};

describe("wallClock", () => {
  it("指定したタイムゾーンの日時を返し、日付の変わり目は 00:00 になる", () => {
    expect(wallClock(at("2026-12-31T15:00:00Z"), TOKYO)).toBe("2027-01-01T00:00");
    expect(wallClock(at("2026-12-31T14:59:59.999Z"), TOKYO)).toBe("2026-12-31T23:59");
    expect(wallClock(at("2026-12-31T15:00:00Z"), "America/New_York")).toBe("2026-12-31T10:00");
  });
});

describe("blockState", () => {
  const period = { showFrom: "2027-01-10T20:00", showUntil: "2027-01-20T00:00" };

  it.each([
    ["2027-01-10T19:59", "upcoming"],
    ["2027-01-10T20:00", "shown"],
    ["2027-01-19T23:59", "shown"],
    ["2027-01-20T00:00", "ended"],
  ])("%s は %s", (now, state) => {
    expect(blockState(period, now)).toBe(state);
  });

  it("指定がない側には制限がない", () => {
    expect(blockState({}, "2027-01-01T00:00")).toBe("shown");
    expect(blockState({ showFrom: period.showFrom }, "9999-12-31T23:59")).toBe("shown");
    expect(blockState({ showUntil: period.showUntil }, "0001-01-01T00:00")).toBe("shown");
  });
});

describe("shownSections", () => {
  it("表示中のブロックだけを、期間を除いて返す", () => {
    const sections = page(
      heading({ showFrom: "2027-01-02T00:00" }),
      { ...heading({ showFrom: "2026-01-01T00:00", showUntil: "2028-01-01T00:00" }), id: "on" },
      heading({ showUntil: "2027-01-01T00:00" }),
    );
    expect(shownSections(sections, "2027-01-01T00:00")).toEqual([{ type: "blocks", blocks: [{ kind: "heading", id: "on", text: "お知らせ" }] }]);
  });
});

describe("secondsUntilChange", () => {
  // 20:00 in Tokyo.
  const start = at("2027-01-10T11:00:00Z");
  const sections = page(heading({ showFrom: "2027-01-10T20:00", showUntil: "2027-01-10T20:05" }));

  it.each([
    [start - 61_000, 60],
    [start - 60_000, 60],
    [start - 59_999, 59],
    [start - 12_500, 12],
    [start - 500, 0],
    [start, 60],
    [start + 5 * 60_000 - 30_000, 30],
    [start + 5 * 60_000, 60],
  ])("%i では %i 秒", (ms, seconds) => {
    expect(secondsUntilChange(sections, ms, TOKYO, 60)).toBe(seconds);
  });

  it("上限が長ければ先の切り替わりまで数える", () => {
    expect(secondsUntilChange(sections, start - 150_000, TOKYO, 600)).toBe(150);
  });

  it("期間がなければ上限のまま", () => {
    expect(secondsUntilChange(page(heading({})), start - 500, TOKYO, 60)).toBe(60);
  });

  // New York skips from 02:00 to 03:00 on 2027-03-14, so 02:30 arrives with the jump.
  it("夏時間で飛ぶ時刻は、飛んだ瞬間に切り替わる", () => {
    const skipped = page(heading({ showFrom: "2027-03-14T02:30" }));
    expect(secondsUntilChange(skipped, at("2027-03-14T06:59:40Z"), "America/New_York", 60)).toBe(20);
  });
});

describe("timeZoneName", () => {
  it("日本語の名前を返す", () => {
    expect(timeZoneName(TOKYO)).toBe("日本標準時");
  });
});

describe("表示期間の検証", () => {
  const invalid = "日時を正しく入力してください";

  it.each(["2027-02-29T10:00", "2027-01-01T24:00", "2027-01-01T10:00Z", "2027-01-01T10:00:00", "2027-01-01", "12027-01-01T10:00", ""])(
    "%j は受け付けない",
    (value) => {
      expect(errorsFor({ showFrom: value })).toEqual([["showFrom", invalid]]);
      expect(errorsFor({ showUntil: value })).toEqual([["showUntil", invalid]]);
    },
  );

  it("うるう日は受け付ける", () => {
    expect(errorsFor({ showFrom: "2028-02-29T00:00" })).toEqual([]);
  });

  it.each(["2027-01-10T20:00", "2027-01-10T19:59"])("終了が %s で開始以前なら showUntil のエラー", (showUntil) => {
    expect(errorsFor({ showFrom: "2027-01-10T20:00", showUntil })).toEqual([["showUntil", "表示終了は表示開始より後にしてください"]]);
  });

  it("開始の 1 分後の終了は受け付ける", () => {
    expect(errorsFor({ showFrom: "2027-01-10T20:00", showUntil: "2027-01-10T20:01" })).toEqual([]);
  });
});
