// Google, in memory: the endpoints of src/google.ts with the status codes the real ones answer with.
import { vi } from "vitest";
import { SCOPES } from "../src/google";
import { DAY } from "../src/time";

type Event = { id: string; summary: string; description: string; location: string; start: { dateTime: string }; end: { dateTime: string }; attendees?: unknown; cancelled?: true };

export function fakeGoogle() {
  const g = {
    /** Every request fails while true. */
    down: false,
    /** Refresh tokens are no longer accepted while true. */
    revoked: false,
    scopes: SCOPES,
    /** What the host already has in Google. */
    calendars: [
      { id: "alice@gmail.example", summary: "alice@gmail.example", primary: true, accessRole: "owner" },
      { id: "team@group.example", summary: "チーム", accessRole: "reader" },
      { id: "work@group.example", summary: "仕事", accessRole: "owner" },
    ] as { id: string; summary: string; primary?: boolean; accessRole: string }[],
    events: new Map<string, Map<string, Event>>(),
    busy: {} as Record<string, { start: number; end: number }[]>,
    /** Events the host made in Google. Without them, events.list shows what `busy` has. */
    own: {} as Record<string, object[]>,
    /** Calendars whose events cannot be listed. */
    unreadable: new Set<string>(),
    revokedTokens: [] as string[],
    /** Runs while an insert is on its way. */
    onInsert: undefined as (() => Promise<unknown>) | undefined,
    calls: [] as string[],
    /** The events a person sees. */
    shown: () => [...g.events.values()].flatMap((m) => [...m.values()]).filter((e) => !e.cancelled),
  };
  let tokens = 0;
  const json = (body: unknown, status = 200) => Response.json(body, { status });

  const handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    g.calls.push(`${request.method} ${url.pathname}`);
    if (g.down) return json({ error: "backend error: secret-detail" }, 500);

    if (url.host === "oauth2.googleapis.com") {
      const form = new URLSearchParams(await request.text());
      if (url.pathname === "/revoke") return g.revokedTokens.push(form.get("token")!), json({});
      if (form.get("client_secret") !== "test-client-secret") return json({ error: "invalid_client" }, 401);
      const access_token = `access-${++tokens}`;
      if (form.get("grant_type") === "refresh_token") return g.revoked ? json({ error: "invalid_grant" }, 400) : json({ access_token });
      return form.get("code") === "good-code" ? json({ access_token, refresh_token: `refresh-${tokens}`, scope: g.scopes.join(" ") }) : json({ error: "invalid_grant" }, 400);
    }

    if (!request.headers.get("authorization")?.startsWith("Bearer access-")) return json({}, 401);
    const path = url.pathname.replace("/calendar/v3", "").split("/").slice(1).map(decodeURIComponent);
    const body = request.method === "POST" ? await request.json<any>() : undefined;

    if (path[0] === "freeBusy") {
      const [start, end] = [Date.parse(body.timeMin), Date.parse(body.timeMax)];
      if (end - start > 60 * DAY) return json({ error: "timeRangeTooLong" }, 400);
      const primary = g.calendars.find((c) => c.primary)!.id;
      if (g.unreadable.has(primary)) return json({ calendars: { primary: { errors: [{ reason: "notFound" }], busy: [] } } });
      const busy = (g.busy[primary] ?? []).filter((b) => b.start < end && b.end > start);
      return json({ calendars: { primary: { busy: busy.map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() })) } } });
    }

    // One calendar a page, so that only a client that follows the pages sees them all.
    if (path[0] === "users") {
      const at = Number(url.searchParams.get("pageToken") ?? 0);
      return json({ items: g.calendars.slice(at, at + 1), nextPageToken: at + 1 < g.calendars.length ? String(at + 1) : undefined });
    }
    const [, asked, collection, eventId] = path;
    const calendar = g.calendars.find((c) => c.id === asked);
    if (!calendar || collection !== "events") return json({}, 404);
    if (calendar.accessRole !== "owner") return json({}, 403);
    const calendarId = calendar.id;
    const events = g.events.get(calendarId) ?? new Map<string, Event>();
    g.events.set(calendarId, events);
    if (request.method === "GET") {
      if (g.unreadable.has(calendarId)) return json({}, 503);
      const written = [...events.values()].map((e) => ({ status: e.cancelled ? "cancelled" : "confirmed", start: e.start, end: e.end }));
      const plain = (g.busy[calendarId] ?? []).map((b) => ({ start: { dateTime: new Date(b.start).toISOString() }, end: { dateTime: new Date(b.end).toISOString() } }));
      const all = [...(g.own[calendarId] ?? plain), ...written];
      const at = Number(url.searchParams.get("pageToken") ?? 0);
      return json({ items: all.slice(at, at + 1), nextPageToken: at + 1 < all.length ? String(at + 1) : undefined });
    }
    if (request.method === "POST") {
      await g.onInsert?.();
      // Google keeps the id of a deleted event.
      if (events.has(body.id)) return json({}, 409);
      events.set(body.id, body);
      return json(body);
    }
    const event = events.get(eventId!);
    if (!event) return json({}, 404);
    if (event.cancelled) return json({}, 410);
    event.cancelled = true;
    return new Response(null, { status: 204 });
  };

  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init))));
  return g;
}
export type FakeGoogle = ReturnType<typeof fakeGoogle>;
