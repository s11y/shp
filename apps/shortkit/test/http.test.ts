import { PUBLIC_HOST_HEADER } from "@shp/app-sdk";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { as, base, clearDatabase, createLink, expectClicks, get, linkPage, post } from "./helpers";
import { scanCode } from "./scan";

beforeEach(async () => {
  await clearDatabase();
});

const location = async (path: string) => (await get(path)).headers.get("location");
const errorAt = (html: string, field: string) => html.match(new RegExp(`<p id="${field}-error"[^>]*>([^<]*)`))?.[1];
const linkCount = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM links").first<{ n: number }>())!.n;

it("refuses the admin without an identity for this app", async () => {
  await createLink("https://example.org/", "one");
  for (const path of ["/admin", "/admin/new", "/admin/links/one"]) {
    expect((await get(path)).status).toBe(401);
    expect((await get(path, await as("alice", "slotkit"))).status).toBe(401);
    expect((await get(path, await as("alice"))).status).toBe(200);
  }
  expect((await post("/admin/new", { url: "https://example.org/", slug: "two" })).status).toBe(401);
  expect((await post("/admin/links/one", { intent: "delete" })).status).toBe(401);
  expect(await linkCount()).toBe(1);
});

it("sends the visitor of a new link to where it goes", async () => {
  await createLink("https://example.org/a?b=1", "spring");
  const res = await get("/spring?utm=x");
  expect([res.status, res.headers.get("location"), res.headers.get("cache-control")]).toEqual([302, "https://example.org/a?b=1", "no-store"]);
  expect(await location("/SPRING")).toBe("https://example.org/a?b=1");
});

it("adds https to what was typed without it", async () => {
  await createLink("example.org/page", "plain");
  expect(await location("/plain")).toBe("https://example.org/page");
});

it("makes up a slug when none is chosen", async () => {
  const first = await createLink("https://example.org/1");
  const second = await createLink("https://example.org/2");
  expect(first).toMatch(/^[2-9a-hjkmnp-z]{6}$/);
  expect(second).not.toBe(first);
  expect(await location(`/${first}`)).toBe("https://example.org/1");
  expect(await location(`/${second}`)).toBe("https://example.org/2");
});

it("leaves the first link alone when its slug is asked for again", async () => {
  await createLink("https://example.org/first", "mine");
  const res = await post("/admin/new", { url: "https://example.org/second", slug: "MINE" }, await as("bob"));
  expect(res.status).toBe(409);
  const html = await res.text();
  expect(errorAt(html, "slug")).toContain("もう使われています");
  expect(html).toContain('value="https://example.org/second"');
  expect(html).toContain('value="MINE"');
  expect(await location("/mine")).toBe("https://example.org/first");
  expect(await linkCount()).toBe(1);
});

it.each([
  [{ url: "https://example.org/", slug: "admin" }, "slug"],
  [{ url: "https://example.org/", slug: "assets" }, "slug"],
  [{ url: "https://example.org/", slug: "a_b" }, "slug"],
  [{ url: "https://example.org/", slug: "-a" }, "slug"],
  [{ url: "javascript:alert(1)", slug: "ok" }, "url"],
  [{ url: `${base}/other`, slug: "ok" }, "url"],
  [{ url: "https://me:secret@example.org/", slug: "ok" }, "url"],
  [{ url: "", slug: "ok" }, "url"],
])("refuses %o and says so under the %s field", async (fields, field) => {
  const res = await post("/admin/new", fields, await as("alice"));
  expect(res.status).toBe(400);
  const html = await res.text();
  expect(errorAt(html, field)).toBeTruthy();
  expect(html).toContain(`value="${fields.slug}"`);
  expect(await linkCount()).toBe(0);
});

it("counts the people who open a link, and not bots or browsers looking ahead", async () => {
  await createLink("https://example.org/", "count");
  for (const res of [
    await get("/count", {}, "HEAD"),
    await get("/count", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
    await get("/count", { "user-agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" }),
    await get("/count", { "sec-purpose": "prefetch;prerender" }),
    await get("/count", { purpose: "prefetch" }),
  ]) {
    expect(res.status).toBe(302);
  }
  // Counts are written in the order of the requests, so once this one shows, any before it would too.
  await get("/count", { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1" });
  await expectClicks("count", 1);
});

it("counts every one of the clicks that arrive at once", async () => {
  await createLink("https://example.org/", "busy");
  await Promise.all(Array.from({ length: 20 }, () => get("/busy")));
  await expectClicks("busy", 20);
  expect((await (await get("/admin", await as("alice"))).text()).replaceAll("<!-- -->", "")).toContain("クリック 20回");
});

it("shows the clicks of the last 30 days by the day in Japan", async () => {
  await createLink("https://example.org/", "days");
  const HOUR = 3_600_000;
  // Japan's midnight that began today.
  const midnight = Math.floor((Date.now() + 9 * HOUR) / (24 * HOUR)) * 24 * HOUR - 9 * HOUR;
  const at = (time: number, count: number) => env.DB.prepare("INSERT INTO clicks VALUES ('days', ?, ?)").bind(time / HOUR, count).run();
  await at(midnight, 2);
  await at(midnight - HOUR, 3);
  await at(midnight - 29 * 24 * HOUR, 5);
  await at(midnight - 29 * 24 * HOUR - HOUR, 7);
  const html = await linkPage("days");
  expect(html).toContain("全部で 17回・過去30日は 10回");
  const counts = [...html.matchAll(/<li>[\d/]+ (\d+)回<\/li>/g)].map((match) => Number(match[1]));
  expect(counts).toEqual([5, ...Array(27).fill(0), 3, 2]);
});

it("keeps one member out of another's link, and lets an admin in", async () => {
  await createLink("https://example.org/secret", "alices");
  const bob = await as("bob");
  expect(await (await get("/admin", bob)).text()).not.toContain("example.org/secret");
  expect((await get("/admin/links/alices", bob)).status).toBe(404);
  expect((await post("/admin/links/alices", { url: "https://evil.example/" }, bob)).status).toBe(404);
  expect((await post("/admin/links/alices", { intent: "delete" }, bob)).status).toBe(404);
  expect(await location("/alices")).toBe("https://example.org/secret");

  const boss = await as("boss", "shortkit", "admin");
  expect(await (await get("/admin", boss)).text()).toContain("example.org/secret");
  expect(await linkPage("alices", "boss", "admin")).toContain("example.org/secret");
  expect((await post("/admin/links/alices", { url: "https://example.org/fixed" }, boss)).status).toBe(200);
  expect(await location("/alices")).toBe("https://example.org/fixed");
  expect((await post("/admin/links/alices", { intent: "delete" }, boss)).status).toBe(302);
  expect((await get("/alices")).status).toBe(404);
});

it("changes where a link goes, and keeps the old destination when the new one is refused", async () => {
  const alice = await as("alice");
  await createLink("https://example.org/old", "move");
  expect((await post("/admin/links/move", { url: "example.org/new" }, alice)).status).toBe(200);
  expect(await location("/move")).toBe("https://example.org/new");

  const refused = await post("/admin/links/move", { url: "javascript:alert(1)" }, alice);
  expect(refused.status).toBe(400);
  const html = await refused.text();
  expect(errorAt(html, "url")).toContain("http か https");
  expect(html).toContain('value="javascript:alert(1)"');
  expect(await location("/move")).toBe("https://example.org/new");
});

it("stops a deleted link and forgets its clicks", async () => {
  await createLink("https://example.org/", "gone");
  await get("/gone");
  await expectClicks("gone", 1);
  const res = await post("/admin/links/gone", { intent: "delete" }, await as("alice"));
  expect([res.status, res.headers.get("location")]).toEqual([302, "/admin"]);
  expect((await get("/gone")).status).toBe(404);
  await createLink("https://example.org/", "gone");
  await expectClicks("gone", 0);
});

it("says a link is not found when there is none, whatever was asked for", async () => {
  for (const path of ["/nothing", "/admin-", "/a_b", "/favicon.ico", "/%E3%81%82", "/%zz", `/${"x".repeat(200)}`, "/no/such"]) {
    expect([path, (await get(path)).status]).toEqual([path, 404]);
  }
  expect(await (await get("/nothing")).text()).toContain("ページが見つかりません");
});

it("has the shp logo as the tab icon, in the admin and on a page for visitors", async () => {
  for (const page of [await get("/admin", await as("alice")), await get("/nothing")]) {
    expect(await page.text()).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
  }
});

it("shows short links on the public host when the gateway names one", async () => {
  await createLink("https://example.org/", "split");
  const admin = { ...(await as("alice")), [PUBLIC_HOST_HEADER]: "s.example" };
  for (const path of ["/admin", "/admin/links/split"]) {
    const html = await (await get(path, admin)).text();
    expect(html).toContain("s.example/split");
    expect(html).not.toContain("example.com/split");
  }
  expect(await (await get("/admin", await as("alice"))).text()).toContain("example.com/split");

  for (const url of ["https://s.example/split", `${base}/split`]) {
    expect((await post("/admin/new", { url, slug: "loop" }, admin)).status).toBe(400);
    expect((await post("/admin/links/split", { url }, admin)).status).toBe(400);
  }
  expect(await linkCount()).toBe(1);
});

it("names a link with its title, which can be changed and taken away", async () => {
  const alice = await as("alice");
  await post("/admin/new", { url: "https://example.org/", slug: "named", title: " 春のセール " }, alice);
  const heading = async () => (await linkPage("named")).match(/<h1[^>]*>([^<]*)/)?.[1];
  const listed = async () => (await (await get("/admin", alice)).text()).match(/ui-row-title">([^<]*)/)?.[1];
  expect([await heading(), await listed()]).toEqual(["春のセール", "春のセール"]);

  expect((await post("/admin/links/named", { url: "https://example.org/", title: "夏のセール" }, alice)).status).toBe(200);
  expect(await heading()).toBe("夏のセール");

  const refused = await post("/admin/links/named", { url: "https://example.org/new", title: "あ".repeat(81) }, alice);
  expect(refused.status).toBe(400);
  expect(errorAt(await refused.text(), "title")).toContain("80文字以内");
  expect([await heading(), await location("/named")]).toEqual(["夏のセール", "https://example.org/"]);

  await post("/admin/links/named", { url: "https://example.org/", title: "" }, alice);
  expect([await heading(), await listed()]).toEqual(["named", "example.com/named"]);
});

it("shows a QR code that opens the short link, on the public host when there is one", async () => {
  // As long as a short link gets.
  const slug = await createLink("https://example.org/", "q".repeat(40));
  const scan = async (headers: HeadersInit) => {
    const html = await (await get(`/admin/links/${slug}`, headers)).text();
    const [, size, path] = html.match(/のQRコード" viewBox="0 0 (\d+) \d+"[^>]*><path d="([^"]+)"/)!;
    return scanCode({ size: Number(size), path: path! });
  };
  const alice = await as("alice");
  expect(await scan(alice)).toBe(`${base}/${slug}`);
  expect(await scan({ ...alice, [PUBLIC_HOST_HEADER]: "s.example" })).toBe(`http://s.example/${slug}`);
});

it("shows the links 20 at a time, newest first", async () => {
  const add = (owner: string, i: number) => env.DB.prepare("INSERT INTO links (slug, owner_id, url, created_at) VALUES (?, ?, 'https://example.org/', ?)").bind(`${owner}-${i}`, owner, i);
  const alice = await as("alice");
  await get("/admin", alice);
  await get("/admin", await as("bob"));
  await env.DB.batch([...Array.from({ length: 20 }, (_, i) => add("alice", i + 1)), add("bob", 99)]);
  const show = async (query: string, headers = alice) => {
    const html = await (await get(`/admin${query}`, headers)).text();
    return { slugs: [...html.matchAll(/ui-row-title">[^<]*\/([^<]*)/g)].map((match) => match[1]), at: html.match(/aria-current="page">(\d+ \/ \d+)/)?.[1] };
  };
  const newest = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => `alice-${from - i}`);
  expect(await show("")).toEqual({ slugs: newest(20, 1), at: undefined });

  await add("alice", 21).run();
  expect(await show("")).toEqual({ slugs: newest(21, 2), at: "1 / 2" });
  expect(await show("?page=2")).toEqual({ slugs: ["alice-1"], at: "2 / 2" });
  expect(await show("?page=9")).toEqual({ slugs: ["alice-1"], at: "2 / 2" });
  for (const page of ["0", "-1", "1.5", "x", "", "1e999"]) expect((await show(`?page=${page}`)).at).toBe("1 / 2");
  expect((await show("?page=2", await as("boss", "shortkit", "admin"))).slugs).toEqual(["alice-2", "alice-1"]);
});

it("invites whoever has no links to make one, until they have", async () => {
  const list = async (user: string) => (await get("/admin", await as(user))).text();
  await createLink("https://example.org/", "alices");
  expect(await list("bob")).toContain("リンクはまだありません");
  expect(await list("bob")).toMatch(/<a [^>]*href="\/admin\/new"/);
  expect(await list("alice")).not.toContain("リンクはまだありません");
  expect(await list("alice")).toMatch(/<a [^>]*href="\/admin\/new"/);
});
