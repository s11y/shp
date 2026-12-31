import { epochHour, HOUR_MS } from "./hour";

// What the stats screen can show, in days up to now. "all" goes back to the first count.
export const PERIODS = [7, 30, 90, 365, "all"] as const;
export type Period = (typeof PERIODS)[number];

export const periodOf = (request: Request): Period => {
  const asked = new URL(request.url).searchParams.get("days");
  return PERIODS.find((period) => String(period) === asked) ?? 30;
};

// A local day, as YYYY-MM-DD, and the epoch hours in it: `start` to just before `end`.
// An hour belongs to the local day it starts in. That is exact for time zones on whole hours.
export type LocalDay = { date: string; start: number; end: number };

const DAY_MS = 24 * HOUR_MS;

// Every local day of the period, oldest first. `oldestHour` is the first hour with a count, if there is any.
export function localDays(period: Period, { now, timeZone, oldestHour }: { now: number; timeZone: string; oldestHour: number | null }): LocalDay[] {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dateOf = (hour: number) => {
    const parts = Object.fromEntries(format.formatToParts(hour * HOUR_MS).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };

  const today = dateOf(epochHour(now));
  // Calendar arithmetic on the date itself, so a 23 or 25 hour day does not skip or repeat one.
  const daysBack = (days: number) => new Date(Date.parse(today) - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  // A page counted since yesterday still gets a week, so that the chart has a line to draw.
  const first = period === "all" ? [daysBack(7), dateOf(oldestHour ?? epochHour(now))].sort()[0]! : daysBack(period);

  // No time zone is more than 14 hours ahead of UTC.
  let start = epochHour(Date.parse(first)) - 14;
  while (dateOf(start) < first) start++;

  const days: LocalDay[] = [];
  for (let date = dateOf(start); date <= today; date = dateOf(start)) {
    // No day is shorter than 23 hours, so most days take two looks.
    let end = start + 23;
    while (dateOf(end) === date) end++;
    days.push({ date, start, end });
    start = end;
  }
  return days;
}
