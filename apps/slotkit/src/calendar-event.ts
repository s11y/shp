import type { Interval } from "./time";

export type CalendarEvent = Interval & { id: string; title: string; location: string; description: string };

type Booked = Interval & { id: string; title: string; location: string; guestName: string; guestEmail: string; note: string };

/** A booking as the host sees it in their own calendar. */
export const bookingEvent = (b: Booked): CalendarEvent => ({
  id: b.id,
  start: b.start,
  end: b.end,
  location: b.location,
  title: b.guestName ? `${b.title}（${b.guestName}さん）` : b.title,
  description: [b.guestEmail, b.note].filter(Boolean).join("\n"),
});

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
