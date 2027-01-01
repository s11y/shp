import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "../src/slots";
import { DAY, HOUR, isoDate } from "../src/time";
import { as, clearDatabase, createPage, createPoll, get, guest, liveBookings, pageForm, post, TEN } from "./helpers";

beforeEach(async () => {
  await clearDatabase();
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
  expect((await post(path, closed, await as("alice"))).status).toBe(302);
  expect((await post("/b/soudan", guest(TEN))).status).toBe(409);
  expect(await liveBookings()).toBe(0);
});

it("goes back to the list after saving a page, and stays when it cannot be saved", async () => {
  const alice = await as("alice");
  const path = await createPage({ slug: "other" });
  for (const at of ["/admin/pages/new", path]) {
    const res = await post(at, pageForm, alice);
    expect([res.status, res.headers.get("location")]).toEqual([302, "/admin?saved"]);
    await env.DB.prepare("DELETE FROM booking_pages WHERE slug = 'soudan' AND id <> ?").bind(path.split("/").at(-1)!).run();
  }
  const refused = await post("/admin/pages/new", pageForm, alice);
  expect(refused.status).toBe(409);
  expect(await refused.text()).toContain("そのリンクはもう使われています");
});

it("takes bookings between the two dates of a page", async () => {
  const alice = await as("alice");
  const path = await createPage();
  const day = (offset: number) => isoDate(TEN + offset * DAY);
  for (const [dates, status] of [[{ firstDay: day(1) }, 409], [{ lastDay: day(-1) }, 409], [{ firstDay: day(0), lastDay: day(0) }, 302]] as const) {
    expect((await post(path, { ...pageForm, ...dates }, alice)).status).toBe(302);
    expect((await post("/b/soudan", guest(TEN))).status).toBe(status);
  }
  expect(await (await get(path, alice)).text()).toContain(`name="lastDay" value="${day(0)}"`);
  const refused = await post(path, { ...pageForm, firstDay: day(1), lastDay: day(0) }, alice);
  expect(refused.status).toBe(400);
  expect(await refused.text()).toMatch(/<p id="firstDay-error"[^>]*>受付期間の終了日は、開始日以降/);
});

it("keeps the number of days of a page saved before it had dates", async () => {
  const path = await createPage();
  await env.DB.prepare("UPDATE booking_pages SET rules = json_set(json_remove(rules, '$.firstDay', '$.lastDay'), '$.horizonDays', 7)").run();
  const last = Date.now() + 7 * DAY;
  expect(await (await get(path, await as("alice"))).text()).toContain(`name="lastDay" value="${isoDate(last)}"`);
  expect((await post("/b/soudan", guest(TEN + 6 * DAY))).status).toBe(409);
  expect((await post("/b/soudan", guest(TEN + 5 * DAY))).status).toBe(302);
});

it("says what is wrong at each field of a page, in place of the browser", async () => {
  const alice = await as("alice");
  const path = await createPage();
  const errorAt = (html: string, field: string) => html.match(new RegExp(`<p id="${field}-error"[^>]*>([^<]*)`))?.[1];
  for (const at of ["/admin/pages/new", path]) {
    expect(await (await get(at, alice)).text()).toMatch(/<form[^>]* noValidate=""/i);
    const res = await post(at, { ...pageForm, title: " ", slug: "A!" }, alice);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(errorAt(html, "title")).toBe("タイトルを入力してください");
    expect(errorAt(html, "slug")).toContain("半角の英小文字");
  }
  const taken = await (await post("/admin/pages/new", pageForm, alice)).text();
  expect(errorAt(taken, "slug")).toContain("もう使われています");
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
  expect((await post("/admin?index", { cancel: form.bookingId }, bob)).status).toBe(200);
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

it("shows each list 20 at a time, on a page of its own", async () => {
  const [alice, boss] = [await as("alice"), await as("boss", "slotkit", "admin")];
  await get("/admin", alice);
  const two = (i: number) => String(i).padStart(2, "0");
  const addPage = (i: number) =>
    env.DB.prepare("INSERT INTO booking_pages (id, host_id, slug, title, description, location, rules, is_open) VALUES (?1, 'alice', ?1, ?1, '', '', ?2, 1)").bind(`page-${two(i)}`, JSON.stringify(DEFAULT_RULES));
  const addPoll = (i: number) =>
    env.DB.prepare("INSERT INTO polls (id, host_id, title, description, location, duration_min, options, created_at) VALUES (?1, 'alice', ?1, '', '', 60, '[]', 0)").bind(`poll-${two(i)}`);
  const addBooking = (i: number) =>
    env.DB.prepare("INSERT INTO bookings (id, host_id, title, location, start_at, end_at, guest_name, guest_email, note) VALUES (?1, 'alice', ?1, '', ?2, ?3, '', '', '')").bind(`booking-${two(i)}`, TEN, TEN + HOUR);
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const show = async (path: string, headers = alice) => {
    const html = (await (await get(path, headers)).text()).split("<script")[0]!;
    const seen = (name: string) => [...new Set([...html.matchAll(new RegExp(`>(${name}-\\d\\d)<`, "g"))].map((match) => match[1]))];
    return { pages: seen("page"), polls: seen("poll"), bookings: seen("booking"), at: [...html.matchAll(/aria-current="page">(\d+ \/ \d+)/g)].map((match) => match[1]), html };
  };
  const names = (name: string, from: number, to: number) => upTo(to).slice(from - 1).map((i) => `${name}-${two(i)}`);

  await env.DB.batch(upTo(20).flatMap((i) => [addPage(i), addPoll(i), addBooking(i)]));
  expect(await show("/admin")).toMatchObject({ pages: names("page", 1, 20), polls: names("poll", 1, 20), bookings: names("booking", 1, 20), at: [] });

  await env.DB.batch([addPage(21), addPoll(21), addBooking(21)]);
  expect(await show("/admin")).toMatchObject({ pages: names("page", 1, 20), polls: names("poll", 1, 20), bookings: names("booking", 1, 20), at: ["1 / 2", "1 / 2", "1 / 2"] });
  const second = await show("/admin?polls=2&bookings=9");
  expect(second).toMatchObject({ pages: names("page", 1, 20), polls: ["poll-21"], bookings: ["booking-21"], at: ["1 / 2", "2 / 2", "2 / 2"] });
  expect(second.html).toContain('href="/admin?polls=2&amp;bookings=9&amp;pages=2#pages"');
  for (const page of ["0", "-1", "1.5", "x", ""]) expect((await show(`/admin?pages=${page}`)).at[0]).toBe("1 / 2");
  expect(await show("/admin/team?pages=2", boss)).toMatchObject({ pages: ["page-21"], bookings: names("booking", 1, 20), at: ["2 / 2", "1 / 2"] });

  const { feed_token } = (await env.DB.prepare("SELECT feed_token FROM hosts WHERE id = 'alice'").first<{ feed_token: string }>())!;
  expect((await (await get(`/feed/${feed_token}`)).text()).match(/BEGIN:VEVENT/g)).toHaveLength(21);
});

it("says what goes in each list while it is empty, and offers to make the first one", async () => {
  const see = async (path: string) => (await get(path, await as("alice"))).text();
  expect(await see("/admin")).toContain("予約ページはまだありません");
  expect(await see("/admin")).toContain("日程調整はまだありません");
  expect(await see("/admin")).toContain("今後の予定はまだありません");
  expect(await see("/admin/calendars")).toContain("iCal のカレンダーはまだありません");
  await createPage();
  await createPoll();
  expect(await see("/admin")).not.toMatch(/(予約ページ|日程調整)はまだありません/);
  for (const to of ["/admin/pages/new", "/admin/polls/new"]) expect(await see("/admin")).toContain(`href="${to}"`);
  await post("/b/soudan", guest(TEN));
  expect(await see("/admin")).not.toContain("今後の予定はまだありません");
});

it("has the shp logo as the tab icon, in the admin and on a page for guests", async () => {
  for (const page of [await get("/admin", await as("alice")), await get("/b/soudan")]) {
    expect(await page.text()).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
  }
});
