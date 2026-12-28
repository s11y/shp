// The Google Calendar API, as far as Slotkit uses it. Google's error bodies are never kept: they can quote what was sent.
import { z } from "zod";
import type { CalendarEvent } from "./calendar-event";
import { JST, type BusyTime, type Interval } from "./time";

export type GoogleClient = { id: string; secret: string };

export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events.owned",
  "https://www.googleapis.com/auth/calendar.freebusy",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/calendar/v3";

export class GoogleError extends Error {
  /** `status` is null when there was no answer to use. `dead` means that only connecting again helps. */
  constructor(readonly status: number | null, readonly dead = false) {
    super(`Google ${status ?? "no answer"}`);
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new GoogleError(null);
  }
}

async function read<T extends z.ZodType>(res: Response, schema: T): Promise<z.infer<T>> {
  if (!res.ok) throw new GoogleError(res.status);
  const parsed = schema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new GoogleError(null);
  return parsed.data;
}

const api = (token: string, path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
  send(API + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// --- OAuth --------------------------------------------------------------------------------------

export const authUrl = (client: GoogleClient, redirectUri: string, state: string) =>
  `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  })}`;

const tokenRequest = (client: GoogleClient, fields: Record<string, string>) =>
  send(TOKEN_URL, { method: "POST", body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...fields }) });

const Grant = z.object({ access_token: z.string(), refresh_token: z.string(), scope: z.string() });

export async function exchangeCode(client: GoogleClient, code: string, redirectUri: string) {
  const res = await tokenRequest(client, { grant_type: "authorization_code", code, redirect_uri: redirectUri });
  const grant = await read(res, Grant);
  return { accessToken: grant.access_token, refreshToken: grant.refresh_token, scopes: grant.scope.split(" ") };
}

export async function accessToken(client: GoogleClient, refreshToken: string): Promise<string> {
  const res = await tokenRequest(client, { grant_type: "refresh_token", refresh_token: refreshToken });
  if (res.status === 400) {
    const body = z.object({ error: z.string() }).safeParse(await res.json().catch(() => null));
    throw new GoogleError(400, body.data?.error === "invalid_grant");
  }
  return (await read(res, z.object({ access_token: z.string() }))).access_token;
}

export async function revoke(refreshToken: string): Promise<void> {
  await send("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: refreshToken }) });
}

// --- Calendars ----------------------------------------------------------------------------------

const CalendarList = z.object({
  items: z.array(z.object({ id: z.string(), summary: z.string(), summaryOverride: z.string().optional(), primary: z.boolean().optional(), accessRole: z.string() })).default([]),
  nextPageToken: z.string().optional(),
});

/** Bookings can only be written to an `owned` calendar. */
export type GoogleCalendar = { id: string; name: string; primary: boolean; owned: boolean };

export async function listCalendars(token: string): Promise<GoogleCalendar[]> {
  const found: GoogleCalendar[] = [];
  let pageToken: string | undefined;
  do {
    const query = pageToken ? `?${new URLSearchParams({ pageToken })}` : "";
    const page = await read(await api(token, `/users/me/calendarList${query}`), CalendarList);
    found.push(...page.items.map((c) => ({ id: c.id, name: c.summaryOverride ?? c.summary, primary: c.primary ?? false, owned: c.accessRole === "owner" })));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return found;
}

const Instant = z.iso.datetime({ offset: true }).transform((at) => Date.parse(at));
const FreeBusy = z.object({
  calendars: z.record(z.string(), z.object({ errors: z.array(z.unknown()).optional(), busy: z.array(z.object({ start: Instant, end: Instant })).default([]) })),
});

export async function freeBusy(token: string, ids: string[], window: Interval): Promise<Interval[]> {
  const res = await api(token, "/freeBusy", {
    timeMin: new Date(window.start).toISOString(),
    timeMax: new Date(window.end).toISOString(),
    items: ids.map((id) => ({ id })),
  });
  const { calendars } = await read(res, FreeBusy);
  return ids.flatMap((id) => {
    const calendar = calendars[id];
    // Google answers 200 when one calendar cannot be read. That is not the same as "free".
    if (!calendar || calendar.errors?.length) throw new GoogleError(null);
    return calendar.busy;
  });
}

// An all-day event has a `date`, which means Japan time here.
const When = z.union([
  z.object({ dateTime: Instant }).transform((w) => ({ at: w.dateTime, allDay: false })),
  z.object({ date: z.iso.date() }).transform((w) => ({ at: Date.parse(w.date) - JST, allDay: true })),
]);
const EventTimes = z.object({
  items: z
    .array(z.object({
      status: z.string().optional(),
      transparency: z.string().optional(),
      start: When.optional(),
      end: When.optional(),
      attendees: z.array(z.object({ self: z.boolean().optional(), responseStatus: z.string().optional() })).optional(),
    }))
    .default([]),
  nextPageToken: z.string().optional(),
});

/** Like `freeBusy`, but tells which times are all-day events. Works only for an `owned` calendar. */
export async function busyEvents(token: string, calendarId: string, window: Interval): Promise<BusyTime[]> {
  const busy: BusyTime[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({
      timeMin: new Date(window.start).toISOString(),
      timeMax: new Date(window.end).toISOString(),
      singleEvents: "true",
      maxResults: "2500",
      // Only the host's own answer to an invitation, and never what an event is about.
      maxAttendees: "1",
      fields: "nextPageToken,items(status,transparency,start,end,attendees(self,responseStatus))",
      ...(pageToken ? { pageToken } : {}),
    });
    const page = await read(await api(token, `${events(calendarId)}?${query}`), EventTimes);
    for (const { status, transparency, start, end, attendees } of page.items) {
      if (status === "cancelled" || transparency === "transparent") continue;
      if (attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
      if (start && end && start.at < end.at) busy.push({ start: start.at, end: end.at, ...(start.allDay && { allDay: true }) });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return busy;
}

// --- Events -------------------------------------------------------------------------------------

/** A booking id without its hyphens is a valid event id, so writing the same booking twice makes one event. */
const eventId = (bookingId: string) => bookingId.replaceAll("-", "");
const events = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId)}/events`;

/** No attendees: Google mails nobody. */
export async function insertEvent(token: string, calendarId: string, e: CalendarEvent): Promise<void> {
  const res = await api(token, events(calendarId), {
    id: eventId(e.id),
    summary: e.title,
    description: e.description,
    location: e.location,
    start: { dateTime: new Date(e.start).toISOString() },
    end: { dateTime: new Date(e.end).toISOString() },
  });
  if (!res.ok && res.status !== 409) throw new GoogleError(res.status);
}

export async function deleteEvent(token: string, calendarId: string, bookingId: string): Promise<void> {
  const res = await api(token, `${events(calendarId)}/${eventId(bookingId)}`, undefined, "DELETE");
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new GoogleError(res.status);
}
