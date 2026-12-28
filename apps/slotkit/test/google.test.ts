import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCOPES } from "../src/google";
import { DAY, HOUR } from "../src/time";
import { fakeGoogle, type FakeGoogle } from "./fake-google";
import { as, base, clearDatabase, createPage, get, guest, post, TEN } from "./helpers";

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

describe("connecting", () => {
  it("asks Google for the three scopes, then creates the Slotkit calendar", async () => {
    expect(await page()).toContain("Google カレンダーとつなぐ");
    const { to, state, cookie, setCookie } = await startConnect();
    expect(to.origin + to.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({
      client_id: "test-client-id", redirect_uri: `${base}/admin/calendars/google`, response_type: "code",
      scope: SCOPES.join(" "), access_type: "offline", prompt: "consent",
    });
    expect(setCookie).toMatch(/Path=\/admin\/calendars; HttpOnly; SameSite=Lax; Max-Age=600/);
    expect(await comeBack({ code: "good-code", state }, cookie)).toBe("/admin/calendars");
    expect(google.created()).toHaveLength(1);
    expect(await account()).toMatchObject({ calendar_id: google.created()[0]!.id, read_ids: '["primary"]' });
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
    expect(google.created()).toHaveLength(0);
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

  it("forgets the token when disconnecting, and reuses the calendar when connecting again", async () => {
    await connect();
    const token = (await account())!.refresh_token;
    await post("/admin/calendars", { intent: "disconnect" }, await as("alice"));
    expect(google.revokedTokens).toEqual([token]);
    expect(await account()).toMatchObject({ refresh_token: null, read_ids: "[]", busy: "[]" });
    await connect();
    expect(google.created()).toHaveLength(1);
    expect(await account()).toMatchObject({ read_ids: '["primary"]' });
  });

  it("makes a new calendar when the account no longer has the old one", async () => {
    await connect();
    google.calendars = google.calendars.filter((c) => c.summary !== "Slotkit");
    google.calendars.push({ id: "other@group.example", summary: "Slotkit" });
    await connect();
    expect((await account())!.calendar_id).toBe("slotkit-2@group.example");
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
  const choose = async (...ids: string[]) =>
    post("/admin/calendars", new URLSearchParams([["intent", "choose"], ...ids.map((id) => ["read", id])]), await as("alice"));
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

  it("lists every calendar of the account except the one it writes to", async () => {
    await connect();
    const html = await page();
    expect(html).toContain('value="primary"');
    expect(html).toContain('value="team@group.example"');
    expect(html).not.toContain(`value="${google.created()[0]!.id}"`);
    await choose("primary", google.created()[0]!.id);
    expect((await account())!.read_ids).toBe('["primary"]');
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
