import ICAL from "ical.js";
import type { CalendarEvent } from "./calendar-event";
import { DAY, JST, type BusyTime, type Interval } from "./time";

// All-day events and times without a zone mean Japan time here.
function instant(t: ICAL.Time): number {
  if (t.isDate || t.zone === ICAL.Timezone.localTimezone) {
    return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - JST;
  }
  return t.toUnixTime() * 1000;
}

const MAX_OCCURRENCES = 50_000;

/** The times inside `window` when the calendar's owner is busy. Throws when `text` is not a calendar. */
export function parseBusy(text: string, window: Interval): BusyTime[] {
  const calendar = new ICAL.Component(ICAL.parse(text));
  if (calendar.name !== "vcalendar") throw new Error("not a calendar");
  const events = calendar.getAllSubcomponents("vevent").map((c) => new ICAL.Event(c));

  // An edited occurrence is an event of its own that replaces the original time of its series.
  const replaced = new Set(events.filter((e) => e.isRecurrenceException()).map((e) => `${e.uid} ${instant(e.recurrenceId)}`));

  const busy: BusyTime[] = [];
  const add = (start: number, length: number, allDay: boolean) => {
    if (length > 0 && start < window.end && start + length > window.start) busy.push({ start, end: start + length, ...(allDay && { allDay }) });
  };
  for (const event of events) {
    const { component } = event;
    if (component.getFirstPropertyValue("transp") === "TRANSPARENT") continue;
    if (component.getFirstPropertyValue("status") === "CANCELLED") continue;
    if (!event.startDate) continue;
    const first = instant(event.startDate);
    // Without an end, an all-day event lasts one day and a timed one takes no time.
    const hasEnd = component.hasProperty("dtend") || component.hasProperty("duration");
    const length = hasEnd ? instant(event.endDate) - first : event.startDate.isDate ? DAY : 0;
    if (!event.isRecurring()) {
      add(first, length, event.startDate.isDate);
      continue;
    }
    const times = event.iterator();
    for (let i = 0; i < MAX_OCCURRENCES; i++) {
      const next = times.next();
      if (!next) break;
      const start = instant(next);
      if (start >= window.end) break;
      if (!replaced.has(`${event.uid} ${start}`)) add(start, length, event.startDate.isDate);
    }
  }
  return busy.sort((a, b) => a.start - b.start);
}

export function writeCalendar(events: readonly CalendarEvent[], now: number): string {
  const utc = (at: number) => ICAL.Time.fromJSDate(new Date(at), true);
  const calendar = new ICAL.Component("vcalendar");
  calendar.addPropertyWithValue("version", "2.0");
  calendar.addPropertyWithValue("prodid", "-//slotkit//JA");
  calendar.addPropertyWithValue("x-wr-calname", "slotkit");
  for (const e of events) {
    const event = new ICAL.Component("vevent");
    event.addPropertyWithValue("uid", `${e.id}@slotkit`);
    event.addPropertyWithValue("dtstamp", utc(now));
    event.addPropertyWithValue("dtstart", utc(e.start));
    event.addPropertyWithValue("dtend", utc(e.end));
    event.addPropertyWithValue("summary", e.title);
    if (e.location) event.addPropertyWithValue("location", e.location);
    if (e.description) event.addPropertyWithValue("description", e.description);
    calendar.addSubcomponent(event);
  }
  return calendar.toString();
}

export function icsResponse(events: readonly CalendarEvent[]): Response {
  return new Response(writeCalendar(events, Date.now()), {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, no-store" },
  });
}
