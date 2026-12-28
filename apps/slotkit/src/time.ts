import { z } from "zod";

// Instants are epoch milliseconds. Dates and clock times are Japan time, which has no daylight saving,
// so a fixed offset is exact.
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const JST = 9 * HOUR;

export const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** Midnight, Japan time, of the day that contains `at`. */
export const startOfDay = (at: number) => Math.floor((at + JST) / DAY) * DAY - JST;
export const weekday = (at: number) => new Date(at + JST).getUTCDay();
export const minuteOfDay = (at: number) => Math.floor((at - startOfDay(at)) / MINUTE);

export const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
export const formatTime = (at: number) => clock(minuteOfDay(at));

export function formatDate(at: number) {
  const d = new Date(at + JST);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAYS[d.getUTCDay()]})`;
}

export function formatMonth(at: number) {
  const d = new Date(at + JST);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`;
}

export const dayOfMonth = (at: number) => new Date(at + JST).getUTCDate();

/** Midnight on the first day of the month `offset` months after the one that contains `at`. */
export function startOfMonth(at: number, offset = 0) {
  const d = new Date(at + JST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1) - JST;
}

export type Interval = { start: number; end: number };
/** `allDay` is there only on what an all-day event takes. */
export type BusyTime = Interval & { allDay?: true };

/** The end time repeats the date only when it falls on another day. */
export function formatRange({ start, end }: Interval) {
  const sameDay = startOfDay(start) === startOfDay(end);
  return `${formatDate(start)} ${formatTime(start)}〜${sameDay ? "" : `${formatDate(end)} `}${formatTime(end)}`;
}

/** Busy times as they are kept in the database. */
export const Busy = z.array(z.object({ start: z.number(), end: z.number(), allDay: z.literal(true).optional() }));
