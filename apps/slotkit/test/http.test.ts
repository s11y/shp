import { IDENTITY_HEADER, signIdentity } from "@shp/app-sdk";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "../src/slots";
import { DAY, HOUR, startOfDay } from "../src/time";

const base = "http://example.com";
const everyDay = JSON.stringify(Array(7).fill([{ from: 600, to: 720 }]));
/** 10:00 the day after tomorrow, which the page below always offers. */
const TEN = startOfDay(Date.now()) + 2 * DAY + 10 * HOUR;

async function as(user: string, aud = "slotkit", role = "member") {
  const claims = { sub: user, email: `${user}@example.com`, name: user, role, aud } as Parameters<typeof signIdentity>[1];
  return { [IDENTITY_HEADER]: await signIdentity(JSON.parse(env.TEST_IDENTITY_PRIVATE_KEY), claims) };
}
const get = (path: string, headers: HeadersInit = {}) => exports.default.fetch(base + path, { redirect: "manual", headers });
const post = (path: string, fields: Record<string, string>, headers: HeadersInit = {}) =>
  exports.default.fetch(base + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields) });

const pageForm = {
  title: "相談", slug: "soudan", description: "", location: "https://meet.example/secret", hours: everyDay,
  durationMin: "60", bufferMin: "0", noticeHours: "1", horizonDays: "7", isOpen: "on",
};
const guest = (start: number, bookingId = crypto.randomUUID()) => ({ bookingId, start: String(start), name: "田中", email: "tanaka@example.com", note: "" });
const liveBookings = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE cancelled_at IS NULL").first<{ n: number }>())!.n;

async function createPage(fields: Partial<typeof pageForm> = {}, user = "alice") {
  const res = await post("/admin/pages/new", { ...pageForm, ...fields }, await as(user));
  expect(res.status).toBe(302);
  return res.headers.get("location")!;
}
async function createPoll(options = [TEN, TEN + DAY]) {
  const res = await post("/admin/polls/new", { title: "会食", description: "", location: "", durationMin: "60", options: JSON.stringify(options) }, await as("alice"));
  expect(res.status).toBe(302);
  return res.headers.get("location")!.split("/").at(-1)!;
}

beforeEach(async () => {
  await env.DB.batch(["poll_answers", "polls", "bookings", "booking_pages", "calendars", "hosts"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
afterEach(() => vi.unstubAllGlobals());

it("refuses the admin without an identity for this app", async () => {
  expect((await get("/admin")).status).toBe(401);
  expect((await get("/admin/calendars", await as("alice", "stagekit"))).status).toBe(401);
  expect((await post("/admin/pages/new", pageForm)).status).toBe(401);
  expect((await get("/admin", await as("alice"))).status).toBe(200);
});

it("books an open time, then stops offering it", async () => {
  await createPage();
  const before = await (await get("/b/soudan")).text();
  expect(before).toContain(String(TEN));
  expect(before).not.toContain("meet.example");

  const form = guest(TEN);
  const res = await post("/b/soudan", form);
  expect(res.headers.get("location")).toBe(`/r/${form.bookingId}`);
  expect(await (await get(`/r/${form.bookingId}`)).text()).toContain("meet.example/secret");
  expect(await (await get("/b/soudan")).text()).not.toContain(String(TEN));
});

it("sending the same form twice makes one booking", async () => {
  await createPage();
  const form = guest(TEN);
  const results = await Promise.all([post("/b/soudan", form), post("/b/soudan", form)]);
  expect(results.map((r) => r.headers.get("location"))).toEqual([`/r/${form.bookingId}`, `/r/${form.bookingId}`]);
  expect(await liveBookings()).toBe(1);
});

it("gives a time to one of several guests who ask at once, across the host's pages", async () => {
  await createPage();
  await createPage({ slug: "other" });
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => post(i % 2 ? "/b/other" : "/b/soudan", guest(TEN + (i % 3 ? 0 : HOUR / 2)))));
  expect(results.map((r) => r.status).sort()).toEqual([302, ...Array(7).fill(409)]);
  expect(await liveBookings()).toBe(1);
});

it("refuses a time the page does not offer, and every time once it is closed", async () => {
  const path = await createPage();
  expect((await post("/b/soudan", guest(TEN + 5 * HOUR))).status).toBe(409);
  const { isOpen: _, ...closed } = pageForm;
  expect((await post(path, closed, await as("alice"))).status).toBe(200);
  expect((await post("/b/soudan", guest(TEN))).status).toBe(409);
  expect(await liveBookings()).toBe(0);
});

it("frees the time when the guest cancels", async () => {
  await createPage();
  const form = guest(TEN);
  await post("/b/soudan", form);
  await post(`/r/${form.bookingId}`, {});
  expect((await get(`/r/${form.bookingId}/event.ics`)).status).toBe(404);
  expect((await post("/b/soudan", guest(TEN))).status).toBe(302);
});

it("keeps one host out of another's things", async () => {
  const path = await createPage();
  const bob = await as("bob");
  expect((await get(path, bob)).status).toBe(404);
  expect((await post(path, { ...pageForm, title: "x" }, bob)).status).toBe(404);
  expect((await post("/admin/pages/new", pageForm, bob)).status).toBe(409);
  const form = guest(TEN);
  await post("/b/soudan", form);
  await post("/admin", { cancel: form.bookingId }, bob);
  expect(await liveBookings()).toBe(1);
  const poll = await createPoll();
  expect((await get(`/admin/polls/${poll}`, bob)).status).toBe(404);
  expect((await post(`/admin/polls/${poll}`, { decide: String(TEN) }, bob)).status).toBe(404);
});

it("lets only an admin see everyone's bookings, close a page and cancel a booking", async () => {
  const pageId = (await createPage()).split("/").at(-1)!;
  const form = guest(TEN);
  await post("/b/soudan", form);
  const bob = await as("bob");
  expect((await get("/admin/team", bob)).status).toBe(403);
  expect((await post("/admin/team", { close: pageId }, bob)).status).toBe(403);
  expect((await post("/admin/team", { cancel: form.bookingId }, bob)).status).toBe(403);
  expect(await (await get("/admin", bob)).text()).not.toContain("/admin/team");
  expect(await liveBookings()).toBe(1);

  const boss = await as("boss", "slotkit", "admin");
  expect(await (await get("/admin", boss)).text()).toContain("/admin/team");
  const seen = await (await get("/admin/team", boss)).text();
  expect(seen).toContain("tanaka@example.com");
  expect(seen).not.toContain("meet.example");
  expect((await post("/admin/team", { close: pageId }, boss)).status).toBe(200);
  expect((await post("/b/soudan", guest(TEN + HOUR))).status).toBe(409);
  expect(await liveBookings()).toBe(1);
  await post("/admin/team", { cancel: form.bookingId }, boss);
  expect(await liveBookings()).toBe(0);
});

it("collects answers, lets a person edit theirs, and decides once", async () => {
  const id = await createPoll();
  const answer = (name: string, vote: string) => ({ name, comment: "", [`vote-${TEN}`]: vote, [`vote-${TEN + DAY}`]: "no" });
  expect((await post(`/p/${id}`, { name: "佐藤", comment: "", [`vote-${TEN}`]: "yes" })).status).toBe(400);
  const first = await post(`/p/${id}`, answer("佐藤", "maybe"));
  const cookie = first.headers.get("set-cookie")!.split(";")[0]!;
  await post(`/p/${id}`, answer("佐藤", "yes"), { cookie });
  await post(`/p/${id}`, answer("鈴木", "yes"));
  const { results } = await env.DB.prepare("SELECT id, name, votes FROM poll_answers ORDER BY created_at").all<{ id: string; name: string; votes: string }>();
  expect(results.map((r) => [r.name, JSON.parse(r.votes)[TEN]])).toEqual([["佐藤", "yes"], ["鈴木", "yes"]]);
  const seenByOthers = await (await get(`/p/${id}`)).text();
  for (const r of results) expect(seenByOthers).not.toContain(r.id);

  const alice = await as("alice");
  expect((await post(`/admin/polls/${id}`, { decide: String(TEN) }, alice)).status).toBe(200);
  expect((await post(`/admin/polls/${id}`, { decide: String(TEN + DAY) }, alice)).status).toBe(409);
  expect(await (await get(`/p/${id}`)).text()).toContain("この日時に決まりました");
  expect((await post(`/p/${id}`, answer("高橋", "yes"))).status).toBe(409);
  expect(await (await get(`/p/${id}/event.ics`)).text()).toContain("SUMMARY:会食");
  const booking = await env.DB.prepare("SELECT id FROM bookings").first<{ id: string }>();
  expect((await post(`/r/${booking!.id}`, {})).status).toBe(404);
});

it("hides times that are busy in a connected calendar, and keeps them hidden when it stops answering", async () => {
  const utc = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const calendar = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:${utc(TEN)}\r\nDTEND:${utc(TEN + HOUR)}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  const fetched = vi.fn(async () => new Response(calendar));
  vi.stubGlobal("fetch", fetched);
  const alice = await as("alice");
  await createPage();
  expect((await post("/admin/calendars", { name: "x", url: "http://cal.example/a.ics" }, alice)).status).toBe(400);
  expect((await post("/admin/calendars", { name: "仕事", url: "webcal://cal.example/a.ics" }, alice)).status).toBe(200);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect((await post("/b/soudan", guest(TEN))).status).toBe(409);

  fetched.mockImplementation(async () => new Response("down", { status: 500 }));
  await env.DB.prepare("UPDATE calendars SET fetched_at = fetched_at - ?").bind(HOUR).run();
  const page = await (await get("/b/soudan")).text();
  expect(page).not.toContain(String(TEN));
  expect(page).toContain(String(TEN + HOUR));
  expect(await (await get("/admin", alice)).text()).toContain("を読み込めていません");
});

it("serves the host's bookings only to someone who has the feed address", async () => {
  await createPage();
  await post("/b/soudan", guest(TEN));
  const { feed_token } = (await env.DB.prepare("SELECT feed_token FROM hosts").first<{ feed_token: string }>())!;
  const res = await get(`/feed/${feed_token}.ics`);
  expect(res.headers.get("content-type")).toContain("text/calendar");
  expect(await res.text()).toContain("田中");
  expect((await get(`/feed/${crypto.randomUUID()}.ics`)).status).toBe(404);
});

it("offers sensible defaults on a new page", async () => {
  expect(await (await get("/admin/pages/new", await as("alice"))).text()).toContain(`value="${DEFAULT_RULES.durationMin}" selected`);
});
