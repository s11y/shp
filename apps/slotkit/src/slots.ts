import { z } from "zod";
import { DAY, HOUR, MINUTE, formatRange, startOfDay, weekday, type BusyTime, type Interval } from "./time";

const Minutes = z.number().int().min(0).max(24 * 60);
const Range = z.object({ from: Minutes, to: Minutes }).refine((r) => r.from < r.to, "終了は開始より後にしてください");

export const Rules = z.object({
  /** Open hours for each weekday, Sunday first, in minutes from midnight. */
  hours: z.array(z.array(Range).max(6)).length(7),
  durationMin: z.number().int().min(15).max(240),
  bufferMin: z.number().int().min(0).max(120),
  noticeHours: z.number().int().min(0).max(336),
  horizonDays: z.number().int().min(1).max(60),
  /** Whether all-day events leave their days open. Pages saved before this existed have no value. */
  skipAllDay: z.boolean().default(false),
});
export type Rules = z.infer<typeof Rules>;
export type Range = z.infer<typeof Range>;

const office: Range[] = [{ from: 10 * 60, to: 18 * 60 }];
export const DEFAULT_RULES: Rules = {
  hours: [[], office, office, office, office, office, []],
  durationMin: 30,
  bufferMin: 0,
  noticeHours: 24,
  horizonDays: 21,
  skipAllDay: false,
};

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && a.end > b.start;

/** Start times a guest may book. The page shows this list and a booking is checked against it. */
export function openSlots(rules: Rules, busyTimes: readonly BusyTime[], now: number): number[] {
  const busy = rules.skipAllDay ? busyTimes.filter((b) => !b.allDay) : busyTimes;
  const duration = rules.durationMin * MINUTE;
  const buffer = rules.bufferMin * MINUTE;
  const step = Math.min(rules.durationMin, 30) * MINUTE;
  const earliest = now + rules.noticeHours * HOUR;
  const today = startOfDay(now);
  // A set, because two ranges typed for one day may overlap.
  const starts = new Set<number>();
  for (let day = today; day <= today + rules.horizonDays * DAY; day += DAY) {
    for (const { from, to } of rules.hours[weekday(day)]!) {
      for (let start = day + from * MINUTE; start + duration <= day + to * MINUTE; start += step) {
        const needed = { start: start - buffer, end: start + duration + buffer };
        if (start >= earliest && !busy.some((b) => overlaps(needed, b))) starts.add(start);
      }
    }
  }
  return [...starts].sort((a, b) => a - b);
}

const suggested: Range[] = [{ from: 10 * 60, to: 12 * 60 }, { from: 13 * 60, to: 18 * 60 }];

/** Up to `count` free times for a poll: at most one each morning and afternoon, on weekdays, outside lunch. */
export function suggestOptions(durationMin: number, busy: readonly Interval[], now: number, count = 5): number[] {
  const slots = openSlots({ ...DEFAULT_RULES, hours: [[], suggested, suggested, suggested, suggested, suggested, []], durationMin }, busy, now);
  const picked = new Map<number, number>();
  for (const slot of slots) {
    const halfDay = Math.floor((slot - startOfDay(now)) / (DAY / 2));
    if (!picked.has(halfDay)) picked.set(halfDay, slot);
    if (picked.size === count) break;
  }
  return [...picked.values()];
}

/** Free time as lines to paste into a message, with touching slots joined. */
export function slotsAsText(starts: readonly number[], durationMin: number): string {
  const joined: Interval[] = [];
  for (const start of starts) {
    const end = start + durationMin * MINUTE;
    const last = joined.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else joined.push({ start, end });
  }
  return joined.map((i) => `・${formatRange(i)}`).join("\n");
}
