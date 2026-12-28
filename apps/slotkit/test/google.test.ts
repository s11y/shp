import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCOPES } from "../src/google";
import { fakeGoogle, type FakeGoogle } from "./fake-google";
import { as, base, clearDatabase, get, post } from "./helpers";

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
