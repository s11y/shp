// The Google Calendar API, as far as slotkit uses it. Google's error bodies are never kept: they can quote what was sent.
import { z } from "zod";
import type { CalendarEvent } from "./calendar-event";
import { DAY, JST, type BusyTime, type Interval } from "./time";

export type GoogleClient = { id: string; secret: string };

export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events.owned",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

/** All that a guest is asked for: when they are busy, and nothing about what they do then. */
export const GUEST_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";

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

const consentUrl = (client: GoogleClient, redirectUri: string, state: string, rest: Record<string, string>) =>
  `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client.id, redirect_uri: redirectUri, response_type: "code", state, ...rest })}`;

export const authUrl = (client: GoogleClient, redirectUri: string, state: string) =>
  consentUrl(client, redirectUri, state, { scope: SCOPES.join(" "), access_type: "offline", prompt: "consent" });

/** Online access: Google gives no refresh token, so the access ends by itself within the hour. */
export const guestAuthUrl = (client: GoogleClient, redirectUri: string, state: string) =>
  consentUrl(client, redirectUri, state, { scope: GUEST_SCOPE, access_type: "online", prompt: "select_account" });

const tokenRequest = (client: GoogleClient, fields: Record<string, string>) =>
  send(TOKEN_URL, { method: "POST", body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...fields }) });

const redeem = (client: GoogleClient, code: string, redirectUri: string) =>
  tokenRequest(client, { grant_type: "authorization_code", code, redirect_uri: redirectUri });

const GuestGrant = z.object({ access_token: z.string(), scope: z.string() });
const Grant = GuestGrant.extend({ refresh_token: z.string() });

/** Null when the guest did not allow the scope. */
export async function guestToken(client: GoogleClient, code: string, redirectUri: string): Promise<string | null> {
  const grant = await read(await redeem(client, code, redirectUri), GuestGrant);
  return grant.scope.split(" ").includes(GUEST_SCOPE) ? grant.access_token : null;
}

export async function exchangeCode(client: GoogleClient, code: string, redirectUri: string) {
  const grant = await read(await redeem(client, code, redirectUri), Grant);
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

/** Only the events of an `owned` calendar can be read and written. */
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

/** The times that events take, without what they are about. */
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

const FreeBusy = z.object({
  calendars: z.record(z.string(), z.object({ errors: z.array(z.unknown()).optional(), busy: z.array(z.object({ start: Instant, end: Instant })).default([]) })),
});
/** Google refuses a long range, and its documents do not say from what length. */
const FREE_BUSY_RANGE = 60 * DAY;

/** When the person's main calendar is busy. */
export async function primaryBusy(token: string, window: Interval): Promise<Interval[]> {
  const starts: number[] = [];
  for (let start = window.start; start < window.end; start += FREE_BUSY_RANGE) starts.push(start);
  const parts = await Promise.all(starts.map(async (start) => {
    const timeMax = new Date(Math.min(start + FREE_BUSY_RANGE, window.end)).toISOString();
    const res = await api(token, "/freeBusy", { timeMin: new Date(start).toISOString(), timeMax, items: [{ id: "primary" }] });
    const calendar = Object.values((await read(res, FreeBusy)).calendars)[0];
    if (!calendar || calendar.errors?.length) throw new GoogleError(null);
    return calendar.busy;
  }));
  return parts.flat();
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
