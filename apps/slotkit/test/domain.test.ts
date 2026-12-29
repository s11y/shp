import { describe, expect, it } from "vitest";
import { parseBusy, writeCalendar } from "../src/ics";
import { busyWindow, DEFAULT_RULES, openSlots, slotsAsText, suggestOptions, type Rules } from "../src/slots";
import { DAY, formatRange, formatTime, HOUR, MINUTE } from "../src/time";

const at = (jst: string) => Date.parse(`${jst}:00+09:00`);
const window = { start: at("2027-01-01T00:00"), end: at("2027-02-01T00:00") };
const ics = (...lines: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "UID:a", ...lines, "END:VEVENT"];
const show = (busy: { start: number; end: number }[]) => busy.map(formatRange);

describe("openSlots", () => {
  const monday = at("2027-01-04T00:00");
  const rules: Rules = { ...DEFAULT_RULES, hours: [[], [{ from: 600, to: 720 }], [], [], [], [], []], durationMin: 60, noticeHours: 0, lastDay: "2027-01-04" };
  const times = (r: Rules, busy: { start: number; end: number }[] = [], now = monday) => openSlots(r, busy, now).map((s) => (s - monday) / MINUTE);

  it("offers starts every 30 minutes that finish inside the open hours", () => {
    expect(times(rules)).toEqual([600, 630, 660]);
  });
  it("leaves out busy times, and lets a booking touch them when there is no buffer", () => {
    const busy = [{ start: monday + 9 * HOUR, end: monday + 10.5 * HOUR }];
    expect(times(rules, busy)).toEqual([630, 660]);
    expect(times({ ...rules, bufferMin: 30 }, busy)).toEqual([660]);
  });
  it("ignores all-day events, and only those, on a page that says so", () => {
    const busy = [{ start: monday, end: monday + DAY, allDay: true as const }, { start: monday + 10 * HOUR, end: monday + 10.5 * HOUR }];
    expect(times(rules, busy)).toEqual([]);
    expect(times({ ...rules, skipAllDay: true }, busy)).toEqual([630, 660]);
  });
  it("respects the notice period", () => {
    expect(times({ ...rules, noticeHours: 1 }, [], monday + 9.5 * HOUR)).toEqual([630, 660]);
  });
  it("offers the days from the first to the last, both included", () => {
    const days = (r: Partial<Rules>, now = monday) =>
      [...new Set(openSlots({ ...rules, hours: Array(7).fill([{ from: 600, to: 720 }]), ...r }, [], now).map((s) => formatRange({ start: s, end: s }).split(" ")[0]))];
    expect(days({ firstDay: "2027-01-06", lastDay: "2027-01-07" })).toEqual(["1/6(水)", "1/7(木)"]);
    expect(days({ firstDay: "2027-01-01", lastDay: "2027-01-05" })).toEqual(["1/4(月)", "1/5(火)"]);
    expect(days({ lastDay: "2027-01-03" })).toEqual([]);
  });
  it("offers half a year without a last day, or with a later one, and reads busy times for all of it", () => {
    for (const lastDay of [null, "2030-01-01"]) {
      const all = openSlots({ ...rules, hours: Array(7).fill([{ from: 0, to: 1440 }]), bufferMin: 120, lastDay }, [], monday);
      expect(formatRange({ start: all.at(-1)!, end: all.at(-1)! + HOUR })).toBe("7/3(土) 23:00〜7/4(日) 0:00");
      expect(busyWindow(monday).end).toBeGreaterThanOrEqual(all.at(-1)! + 3 * HOUR);
    }
  });
  it("lists a time once when two ranges of a day overlap", () => {
    expect(times({ ...rules, hours: [[], [{ from: 600, to: 720 }, { from: 630, to: 720 }], [], [], [], [], []] })).toEqual([600, 630, 660]);
  });
});

it("suggests one free time each morning and afternoon", () => {
  const now = at("2027-01-03T12:00");
  const busy = [{ start: at("2027-01-05T00:00"), end: at("2027-01-06T00:00") }];
  expect(suggestOptions(60, busy, now, 3).map((start) => formatRange({ start, end: start + HOUR }))).toEqual([
    "1/4(月) 13:00〜14:00", "1/6(水) 10:00〜11:00", "1/6(水) 13:00〜14:00",
  ]);
});

it("shows whole minutes for an instant between them", () => {
  expect(formatTime(at("2027-01-04T19:01") + 21_382)).toBe("19:01");
});

it("joins touching slots into one line of text", () => {
  const ten = at("2027-01-04T10:00");
  expect(slotsAsText([ten, ten + 30 * MINUTE, ten + 5 * HOUR], 30)).toBe("・1/4(月) 10:00〜11:00\n・1/4(月) 15:00〜15:30");
});

describe("parseBusy", () => {
  it("reads UTC, zoned, floating and all-day events", () => {
    const text = ics(
      "BEGIN:VTIMEZONE", "TZID:America/Los_Angeles", "BEGIN:STANDARD", "DTSTART:19701101T020000", "TZOFFSETFROM:-0700", "TZOFFSETTO:-0800", "END:STANDARD", "END:VTIMEZONE",
      ...event("DTSTART:20270104T010000Z", "DTEND:20270104T020000Z"),
      ...event("DTSTART;TZID=America/Los_Angeles:20270104T170000", "DURATION:PT1H"),
      ...event("DTSTART:20270106T100000", "DTEND:20270106T110000"),
      ...event("DTSTART;VALUE=DATE:20270107"),
    );
    expect(show(parseBusy(text, window))).toEqual([
      "1/4(月) 10:00〜11:00", "1/5(火) 10:00〜11:00", "1/6(水) 10:00〜11:00", "1/7(木) 0:00〜1/8(金) 0:00",
    ]);
  });
  it("marks all-day events, also in a series", () => {
    const text = ics(...event("DTSTART;VALUE=DATE:20270130", "RRULE:FREQ=DAILY"), ...event("DTSTART:20270106T100000", "DTEND:20270106T110000"));
    expect(parseBusy(text, window).map((b) => b.allDay)).toEqual([undefined, true, true]);
  });
  it("skips events that are free or cancelled", () => {
    const time = ["DTSTART:20270104T010000Z", "DTEND:20270104T020000Z"];
    expect(parseBusy(ics(...event(...time, "TRANSP:TRANSPARENT"), ...event(...time, "STATUS:CANCELLED")), window)).toEqual([]);
  });
  it("expands a series that began long ago, with removed, moved and cancelled occurrences", () => {
    const text = ics(
      ...event("DTSTART:20200106T010000Z", "DTEND:20200106T020000Z", "RRULE:FREQ=WEEKLY", "EXDATE:20270111T010000Z"),
      ...event("RECURRENCE-ID:20270118T010000Z", "DTSTART:20270119T050000Z", "DTEND:20270119T060000Z"),
      ...event("RECURRENCE-ID:20270125T010000Z", "DTSTART:20270125T010000Z", "DTEND:20270125T020000Z", "STATUS:CANCELLED"),
    );
    expect(show(parseBusy(text, window))).toEqual(["1/4(月) 10:00〜11:00", "1/19(火) 14:00〜15:00"]);
  });
  it("throws on something that is not a calendar", () => {
    expect(() => parseBusy("<html></html>", window)).toThrow();
  });
});

it("writes a calendar that reads back to the same times", () => {
  const start = at("2027-01-04T10:00");
  const text = writeCalendar([{ id: "x", title: "相談, その1; メモ", location: "", description: "a\nb", start, end: start + HOUR }], start - DAY);
  expect(parseBusy(text, window)).toEqual([{ start, end: start + HOUR }]);
  expect(text).toContain("SUMMARY:相談\\, その1\\; メモ");
});
