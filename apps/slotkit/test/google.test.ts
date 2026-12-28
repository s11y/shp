import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCOPES } from "../src/google";
import { DAY, HOUR } from "../src/time";
import { fakeGoogle, type FakeGoogle } from "./fake-google";
import { as, base, clearDatabase, createPage, createPoll, get, guest, liveBookings, pageForm, post, TEN } from "./helpers";

let google: FakeGoogle;
beforeEach(async () => {
  await clearDatabase();
  google = fakeGoogle();
});
afterEach(() => vi.unstubAllGlobals());

const account = (host = "alice") =>
  env.DB.prepare("SELECT * FROM google_accounts WHERE host_id = ?").bind(host).first<Record<string, string | number | null>>();
const page = async (user = "alice", query = "") => (await get(`/admin/calendars${query}`, await as(user))).text();

/** Presses the connect button, as far as the redirect to Google. */
async function startConnect(user = "alice") {
  const res = await post("/admin/calendars", { intent: "connect" }, await as(user));
  expect(res.status).toBe(302);
  const to = new URL(res.headers.get("location")!);
  return { to, state: to.searchParams.get("state")!, cookie: res.headers.get("set-cookie")!.split(";")[0]!, setCookie: res.headers.get("set-cookie")! };
}
/** Comes back from Google, and returns where the host lands. */
async function comeBack(query: Record<string, string>, cookie: string, user = "alice") {
  const res = await get(`/admin/calendars/google?${new URLSearchParams(query)}`, { ...(await as(user)), cookie });
  expect(res.status).toBe(302);
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  return res.headers.get("location")!;
}
async function connect(user = "alice") {
  const { state, cookie } = await startConnect(user);
  expect(await comeBack({ code: "good-code", state }, cookie, user)).toBe("/admin/calendars");
}

const PRIMARY = "alice@gmail.example";
const WORK = "work@group.example";
const chooseCalendars = async (read: string[], write = PRIMARY) =>
  post("/admin/calendars", new URLSearchParams([["intent", "choose"], ["write", write], ...read.map((id) => ["read", id])]), await as("alice"));

describe("connecting", () => {
  it("asks Google for the three scopes, then writes to the main calendar", async () => {
    expect(await page()).toContain("Google カレンダーとつなぐ");
    const { to, state, cookie, setCookie } = await startConnect();
    expect(to.origin + to.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({
      client_id: "test-client-id", redirect_uri: `${base}/admin/calendars/google`, response_type: "code",
      scope: SCOPES.join(" "), access_type: "offline", prompt: "consent",
    });
    expect(setCookie).toMatch(/Path=\/admin\/calendars; HttpOnly; SameSite=Lax; Max-Age=600/);
    expect(await comeBack({ code: "good-code", state }, cookie)).toBe("/admin/calendars");
    expect(await account()).toMatchObject({ calendar_id: PRIMARY, read_ids: '["primary"]' });
    expect(await page()).toContain("接続を解除する");
  });

  it("refuses an answer whose state is not the one it sent", async () => {
    const { state, cookie } = await startConnect();
    expect(await comeBack({ code: "good-code", state: `${state}0` }, cookie)).toBe("/admin/calendars?google=state");
    expect(await comeBack({ code: "good-code", state }, "")).toBe("/admin/calendars?google=state");
    expect(await account()).toBeNull();
    expect(google.calls).toEqual([]);
    expect(await page("alice", "?google=state")).toContain("接続の確認ができませんでした");
    // An unknown code shows nothing, so nobody can put words on this page with a link.
    expect(await page("alice", "?google=zzyzx")).not.toContain("ui-notice-error");
  });

  it("does not connect when the host refuses, or unticks a scope", async () => {
    const first = await startConnect();
    expect(await comeBack({ error: "access_denied", state: first.state }, first.cookie)).toBe("/admin/calendars?google=denied");
    google.scopes = SCOPES.slice(1);
    const second = await startConnect();
    expect(await comeBack({ code: "good-code", state: second.state }, second.cookie)).toBe("/admin/calendars?google=scope");
    expect(await account()).toBeNull();
  });

  it("keeps a working connection when connecting again fails", async () => {
    await connect();
    const before = await account();
    const { state, cookie } = await startConnect();
    expect(await comeBack({ code: "bad-code", state }, cookie)).toBe("/admin/calendars?google=failed");
    google.scopes = [];
    expect(await comeBack({ code: "good-code", state }, cookie)).toBe("/admin/calendars?google=scope");
    expect(await account()).toEqual(before);
  });

  it("forgets the token when disconnecting, and keeps the calendar to write to when connecting again", async () => {
    await connect();
    await chooseCalendars(["primary"], WORK);
    const token = (await account())!.refresh_token;
    await post("/admin/calendars", { intent: "disconnect" }, await as("alice"));
    expect(google.revokedTokens).toEqual([token]);
    expect(await account()).toMatchObject({ refresh_token: null, read_ids: "[]", busy: "[]" });
    await connect();
    expect(await account()).toMatchObject({ calendar_id: WORK, read_ids: '["primary"]' });
  });

  it("writes to the main calendar when the account does not own the chosen one", async () => {
    await connect();
    await chooseCalendars(["primary"], WORK);
    google.calendars.find((c) => c.id === WORK)!.accessRole = "reader";
    await connect();
    expect((await account())!.calendar_id).toBe(PRIMARY);
  });

  it("keeps one host's connection from another", async () => {
    await connect();
    const before = await account();
    expect(await page("bob")).toContain("Google カレンダーとつなぐ");
    expect(await page("bob")).not.toContain("接続を解除する");
    await post("/admin/calendars", { intent: "disconnect" }, await as("bob"));
    expect(await account()).toEqual(before);
    expect(google.revokedTokens).toEqual([]);
  });

  it("is not there without a client id and secret", async () => {
    const { GOOGLE_CLIENT_SECRET } = env;
    env.GOOGLE_CLIENT_SECRET = undefined;
    try {
      expect(await page()).not.toContain("Google カレンダーとつなぐ");
      expect((await post("/admin/calendars", { intent: "connect" }, await as("alice"))).status).toBe(404);
      expect((await get("/admin/calendars/google?code=good-code&state=a", await as("alice"))).status).toBe(404);
    } finally {
      env.GOOGLE_CLIENT_SECRET = GOOGLE_CLIENT_SECRET;
    }
  });
});

describe("busy times", () => {
  const choose = (...ids: string[]) => chooseCalendars(ids);
  /** Makes the saved read old enough that the next page view asks Google again. */
  const age = () => env.DB.prepare("UPDATE google_accounts SET fetched_at = fetched_at - ?").bind(HOUR).run();
  const offered = async (at: number) => (await (await get("/b/soudan")).text()).includes(String(at));

  beforeEach(async () => {
    google.busy.primary = [{ start: TEN, end: TEN + HOUR }];
    google.busy["team@group.example"] = [{ start: TEN + DAY, end: TEN + DAY + HOUR }];
    await createPage();
  });

  it("removes the times that are busy in the chosen calendars", async () => {
    expect(await offered(TEN)).toBe(true);
    await connect();
    expect(await offered(TEN)).toBe(false);
    expect((await post("/b/soudan", guest(TEN))).status).toBe(409);
    expect(await offered(TEN + DAY)).toBe(true);
    expect((await choose("primary", "team@group.example")).status).toBe(200);
    expect(await offered(TEN + DAY)).toBe(false);
  });

  it("offers every calendar to read, and only the host's own to write to", async () => {
    await connect();
    const html = await page();
    for (const id of ["primary", "team@group.example", WORK]) expect(html).toMatch(new RegExp(`<input[^>]*value="${id}"`));
    expect([...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1])).toEqual([PRIMARY, WORK]);
    const before = await account();
    for (const id of ["team@group.example", "nobody@group.example", ""]) expect((await chooseCalendars(["primary"], id)).status).toBe(400);
    expect(await account()).toEqual(before);
  });

  it("lets each link decide whether all-day events count", async () => {
    const day = (at: number) => new Date(at + 9 * HOUR).toISOString().slice(0, 10);
    const timed = (start: number, more = {}) => ({ start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(start + HOUR).toISOString() }, ...more });
    google.own[PRIMARY] = [
      { start: { date: day(TEN) }, end: { date: day(TEN + DAY) } },
      timed(TEN + HOUR),
      timed(TEN + 2 * HOUR, { transparency: "transparent" }),
      timed(TEN + 3 * HOUR, { attendees: [{ self: true, responseStatus: "declined" }] }),
      timed(TEN + 4 * HOUR, { attendees: [{ self: true, responseStatus: "needsAction" }] }),
    ];
    const hours = JSON.stringify(Array(7).fill([{ from: 600, to: 900 }]));
    const edit = await createPage({ slug: "open", hours, skipAllDay: "on" });
    await createPage({ slug: "closed", hours });
    await connect();
    const offers = async (slug: string, day = TEN) => {
      const html = await (await get(`/b/${slug}`)).text();
      return [0, 1, 2, 3, 4].filter((h) => html.includes(String(day + h * HOUR)));
    };
    expect(await offers("open")).toEqual([0, 2, 3]);
    expect(await offers("closed")).toEqual([]);
    expect((await post("/b/closed", guest(TEN))).status).toBe(409);
    expect((await post("/b/open", guest(TEN))).status).toBe(302);
    expect(await (await get(edit, await as("alice"))).text()).toContain('<option value="on" selected="">受け付ける');
    // Someone else's calendar can still be read, though not which of its events are all-day.
    expect((await choose("primary", "team@group.example")).status).toBe(200);
    expect(await offers("open", TEN + DAY)).toEqual([1, 2, 3, 4]);
    // Changing it back closes the days again.
    await post(edit, { ...pageForm, slug: "open", hours }, await as("alice"));
    expect(await offers("open")).toEqual([]);
  });

  it("asks nothing when no calendar is chosen", async () => {
    await connect();
    await choose();
    await age();
    google.calls = [];
    expect(await offered(TEN)).toBe(true);
    expect(google.calls).toEqual([]);
  });

  it("keeps the last good busy times when one calendar cannot be read", async () => {
    await connect();
    await choose("primary", "team@group.example");
    google.busy = {};
    google.unreadable.add("team@group.example");
    await age();
    expect(await offered(TEN)).toBe(false);
    expect(await offered(TEN + DAY)).toBe(false);
    expect((await account())!.read_error).toBe("Google の応答がありませんでした");
    google.unreadable.clear();
    expect(await offered(TEN)).toBe(true);
    expect((await account())!.read_error).toBeNull();
  });

  it("changes nothing when the new choice cannot be read, and says so", async () => {
    await connect();
    const before = await account();
    google.unreadable.add("team@group.example");
    const res = await choose("team@group.example");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Google の応答がありませんでした");
    expect(await account()).toEqual(before);
  });

  it("asks the host to connect again when Google no longer accepts the token", async () => {
    await connect();
    google.revoked = true;
    await age();
    expect(await offered(TEN)).toBe(false);
    const html = await page();
    expect(html).toContain("Google との接続が切れています。つなぎ直してください");
    expect(html).toContain("つなぎ直す");
  });

  it("keeps the chosen calendars when connecting again, unless this account cannot read them", async () => {
    await connect();
    await choose("team@group.example");
    await connect();
    expect((await account())!.read_ids).toBe('["team@group.example"]');
    google.calendars = google.calendars.filter((c) => c.id !== "team@group.example");
    await connect();
    expect((await account())!.read_ids).toBe('["primary"]');
  });

  it("stops reading once disconnected", async () => {
    await connect();
    await post("/admin/calendars", { intent: "disconnect" }, await as("alice"));
    google.calls = [];
    await age();
    expect(await offered(TEN)).toBe(true);
    expect(google.calls).toEqual([]);
  });

  it("gives no token to the browser", async () => {
    await connect();
    const alice = await as("alice");
    const seen: string[] = [];
    const collect = async () => {
      for (const path of ["/admin", "/admin.data", "/admin/calendars", "/admin/calendars.data", "/b/soudan", "/b/soudan.data"]) seen.push(await (await get(path, alice)).text());
    };
    await collect();
    google.down = true;
    await age();
    await collect();
    seen.push(await (await choose("primary")).text());
    google.down = false;
    google.revoked = true;
    await collect();
    for (const body of seen) expect(body).not.toMatch(/refresh-\d|access-\d|test-client-secret|secret-detail/);
    expect(seen.join()).toContain("Google");
  });
});

describe("writing bookings", () => {
  /** A booking is written after the response, so each check waits for it. */
  const dirty = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE google_synced = 0").first<{ n: number }>())!.n;
  const settled = () => vi.waitFor(async () => expect(await dirty()).toBe(0));
  const shown = (n: number) => vi.waitFor(() => expect(google.shown()).toHaveLength(n));
  const writeError = async () => (await account())!.write_error;
  const failedWrite = () => vi.waitFor(async () => expect(await writeError()).not.toBeNull());
  // The cron trigger. The generated type of the built Worker does not list it.
  const scheduled = () => (exports.default as unknown as { scheduled(event: { cron: string }): Promise<unknown> }).scheduled({ cron: "*/10 * * * *" });
  const inserts = () => google.calls.filter((c) => c.startsWith("POST") && c.endsWith("/events"));

  async function book(start = TEN, slug = "soudan") {
    const form = guest(start);
    expect((await post(`/b/${slug}`, form)).status).toBe(302);
    return form.bookingId;
  }

  beforeEach(async () => {
    await createPage();
  });

  it("puts a confirmed booking in the main calendar, without inviting anyone", async () => {
    await connect();
    const id = await book();
    await shown(1);
    await settled();
    expect(google.events.get(PRIMARY)!.get(id.replaceAll("-", ""))).toMatchObject({
      summary: "相談（田中さん）", description: "tanaka@example.com", location: "https://meet.example/secret",
      start: { dateTime: new Date(TEN).toISOString() }, end: { dateTime: new Date(TEN + HOUR).toISOString() },
    });
    expect(google.shown()[0]).not.toHaveProperty("attendees");
  });

  it("writes the bookings that were made before connecting, but not cancelled ones", async () => {
    await book(TEN);
    await post(`/r/${await book(TEN + HOUR)}`, {});
    await connect();
    await settled();
    expect(google.shown().map((e) => e.start.dateTime)).toEqual([new Date(TEN).toISOString()]);
    expect(google.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  it("writes the decided time of a poll", async () => {
    await connect();
    const id = await createPoll();
    await post(`/admin/polls/${id}`, { decide: String(TEN) }, await as("alice"));
    await shown(1);
    expect(google.shown()[0]!.summary).toBe("会食");
  });

  it.each([
    ["the guest", async (id: string) => post(`/r/${id}`, {})],
    ["the host", async (id: string) => post("/admin?index", { cancel: id }, await as("alice"))],
    ["a team admin", async (id: string) => post("/admin/team", { cancel: id }, await as("boss", "slotkit", "admin"))],
  ])("removes the event when %s cancels", async (_, cancel) => {
    await connect();
    const id = await book();
    await shown(1);
    await settled();
    const readAt = async () => Number((await account())!.fetched_at);
    const before = await readAt();
    await cancel(id);
    await shown(0);
    await settled();
    // The busy times are read again last. A read still running would reach into the next test.
    await vi.waitFor(async () => expect(await readAt()).toBeGreaterThan(before));
  });

  it("tells the host on the home page what is failing", async () => {
    const home = async () => (await get("/admin", await as("alice"))).text();
    const unread = "を読み込めていません";
    const unwritten = "決まった予定を反映できていません";
    expect(await home()).toContain("カレンダーがつながっていません");
    await connect();
    for (const text of ["カレンダーがつながっていません", unread, unwritten]) expect(await home()).not.toContain(text);
    google.down = true;
    await book();
    await failedWrite();
    expect(await home()).toContain(unwritten);
    expect(await home()).not.toContain(unread);
    await env.DB.prepare("UPDATE google_accounts SET fetched_at = fetched_at - ?").bind(HOUR).run();
    await get("/b/soudan");
    expect(await home()).toContain(unread);
  });

  it("takes the booking while Google is down, and the scheduled run delivers it", async () => {
    await connect();
    google.down = true;
    await book();
    await failedWrite();
    expect(await liveBookings()).toBe(1);
    expect(await writeError()).toBe("Google カレンダーに書き込めませんでした(HTTP 500)");
    google.down = false;
    await scheduled();
    await shown(1);
    expect(await writeError()).toBeNull();
    expect(await dirty()).toBe(0);
  });

  it("leaves no event when a booking is cancelled before it was delivered", async () => {
    await connect();
    google.down = true;
    const id = await book();
    await failedWrite();
    await post(`/r/${id}`, {});
    google.down = false;
    await scheduled();
    await settled();
    expect(google.shown()).toEqual([]);
    expect(inserts()).toHaveLength(0);
  });

  it("removes the event of a booking that was cancelled while it was being written", async () => {
    await connect();
    google.onInsert = async () => {
      google.onInsert = undefined;
      await env.DB.prepare("UPDATE bookings SET cancelled_at = ?, google_synced = 0").bind(Date.now()).run();
    };
    await book();
    await shown(1);
    // The write that was under way must not count as the last word.
    await vi.waitFor(async () => expect(await dirty()).toBe(1));
    await scheduled();
    await shown(0);
    await settled();
  });

  it("converges when the event is already there", async () => {
    await connect();
    await book();
    await shown(1);
    await settled();
    await env.DB.prepare("UPDATE bookings SET google_synced = 0").run();
    await scheduled();
    await settled();
    expect(inserts()).toHaveLength(2);
    expect(google.shown()).toHaveLength(1);
    expect(await writeError()).toBeNull();
  });

  it("asks the host to connect again when the calendar was deleted in Google, and writes to the main one", async () => {
    await connect();
    await chooseCalendars(["primary"], WORK);
    google.calendars = google.calendars.filter((c) => c.id !== WORK);
    await post("/b/soudan", guest(TEN));
    await vi.waitFor(async () => expect((await account())!.write_error).toContain("見つかりません"));
    expect(await page()).toContain("つなぎ直す</button>");
    await connect();
    await vi.waitFor(() => expect(google.shown()).toHaveLength(1));
    expect(await page()).not.toContain("つなぎ直す</button>");
  });

  it("goes on to other hosts when one of them fails", async () => {
    await connect();
    await createPage({ slug: "bob" }, "bob");
    await connect("bob");
    google.down = true;
    await book(TEN);
    await book(TEN, "bob");
    await failedWrite();
    await vi.waitFor(async () => expect((await account("bob"))!.write_error).not.toBeNull());
    google.down = false;
    // Alice's calendar is gone, so every write for her fails.
    await env.DB.prepare("UPDATE google_accounts SET calendar_id = 'gone@group.example' WHERE host_id = 'alice'").run();
    await scheduled();
    expect(await writeError()).toBe("予約を書き込むカレンダーが Google に見つかりません。選び直してください");
    expect(google.shown()).toHaveLength(1);
    expect((await account("bob"))!.write_error).toBeNull();
  });

  it("offers a cancelled time again at once, though its event was read as busy", async () => {
    const offered = async () => (await (await get("/b/soudan")).text()).includes(String(TEN));
    await connect();
    const id = await book();
    await settled();
    await chooseCalendars(["primary"]);
    expect((await account())!.busy).toContain(String(TEN));
    await post(`/r/${id}`, {});
    await vi.waitFor(async () => expect(await offered()).toBe(true));
  });

  it("writes later bookings to the newly chosen calendar, and still removes earlier ones from the old", async () => {
    const at = (id: string) => [...(google.events.get(id)?.values() ?? [])].filter((e) => !e.cancelled).length;
    await connect();
    const first = await book(TEN);
    await settled();
    expect((await chooseCalendars(["primary"], WORK)).status).toBe(200);
    await book(TEN + HOUR);
    await settled();
    expect([at(PRIMARY), at(WORK)]).toEqual([1, 1]);
    await post(`/r/${first}`, {});
    await settled();
    expect([at(PRIMARY), at(WORK)]).toEqual([0, 1]);
  });

  it("writes the bookings again when another Google account is connected", async () => {
    await connect();
    await book();
    await settled();
    google.calendars = [{ id: "alice2@gmail.example", summary: "alice2@gmail.example", primary: true, accessRole: "owner" }];
    await connect();
    await settled();
    expect(google.events.get("alice2@gmail.example")?.size).toBe(1);
  });

  it("writes nothing once disconnected, and catches up on reconnecting", async () => {
    await connect();
    const first = await book(TEN);
    await shown(1);
    await settled();
    await post("/admin/calendars", { intent: "disconnect" }, await as("alice"));
    google.calls = [];
    await post(`/r/${first}`, {});
    await book(TEN + HOUR);
    await scheduled();
    expect(google.calls).toEqual([]);
    await connect();
    await settled();
    expect(google.shown().map((e) => e.start.dateTime)).toEqual([new Date(TEN + HOUR).toISOString()]);
  });
});
