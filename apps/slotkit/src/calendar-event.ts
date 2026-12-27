import type { Interval } from "./time";

export type CalendarEvent = Interval & { id: string; title: string; location: string; description: string };

export function googleCalendarUrl(e: Omit<CalendarEvent, "id">): string {
  const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(e.start)}/${stamp(e.end)}`,
    details: e.description,
    location: e.location,
  })}`;
}
