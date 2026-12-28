// Google, in memory: the endpoints of src/google.ts with the status codes the real ones answer with.
import { vi } from "vitest";
import { SCOPES } from "../src/google";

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
    /** Calendars that freeBusy reports an error for, inside a 200 answer. */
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
      const calendars = body.items.map(({ id }: { id: string }) => {
        const known = id === "primary" || g.calendars.some((c) => c.id === id);
        if (!known || g.unreadable.has(id)) return [id, { errors: [{ reason: "notFound" }], busy: [] }];
        const busy = (g.busy[id] ?? []).map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() }));
        // What was written is busy too, as in Google.
        const realId = id === "primary" ? g.calendars.find((c) => c.primary)!.id : id;
        const written = [...(g.events.get(realId)?.values() ?? [])].filter((e) => !e.cancelled).map((e) => ({ start: e.start.dateTime, end: e.end.dateTime }));
        return [id, { busy: [...busy, ...written] }];
      });
      return json({ calendars: Object.fromEntries(calendars) });
    }
    // One calendar a page, so that only a client that follows the pages sees them all.
    if (path[0] === "users") {
      const at = Number(url.searchParams.get("pageToken") ?? 0);
      return json({ items: g.calendars.slice(at, at + 1), nextPageToken: at + 1 < g.calendars.length ? String(at + 1) : undefined });
    }
    const [, asked, collection, eventId] = path;
    const calendar = g.calendars.find((c) => (asked === "primary" ? c.primary : c.id === asked));
    if (!calendar || collection !== "events") return json({}, 404);
    if (calendar.accessRole !== "owner") return json({}, 403);
    const calendarId = calendar.id;
    const events = g.events.get(calendarId) ?? new Map<string, Event>();
    g.events.set(calendarId, events);
    if (request.method === "GET") {
      const written = [...events.values()].map((e) => ({ status: e.cancelled ? "cancelled" : "confirmed", start: e.start, end: e.end }));
      const plain = (g.busy[asked!] ?? []).map((b) => ({ start: { dateTime: new Date(b.start).toISOString() }, end: { dateTime: new Date(b.end).toISOString() } }));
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
