import { IDENTITY_HEADER, signIdentity } from "@shp/app-sdk";
import { env, exports } from "cloudflare:workers";
import { expect, vi } from "vitest";

export const base = "http://example.com";

export async function as(user: string, aud = "shortkit", role = "member") {
  const claims = { sub: user, email: `${user}@example.com`, name: user, role, aud } as Parameters<typeof signIdentity>[1];
  return { [IDENTITY_HEADER]: await signIdentity(JSON.parse(env.TEST_IDENTITY_PRIVATE_KEY), claims) };
}
export const get = (path: string, headers: HeadersInit = {}, method = "GET") => exports.default.fetch(base + path, { method, redirect: "manual", headers });
export const post = (path: string, fields: Record<string, string>, headers: HeadersInit = {}) =>
  exports.default.fetch(base + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields) });

/** Makes a link through the form and returns the slug it got. */
export async function createLink(url: string, slug = "", user = "alice") {
  const res = await post("/admin?index", { url, slug }, await as(user));
  expect(res.status).toBe(302);
  return res.headers.get("location")!.split("/").at(-1)!;
}

/** The page of one link, as text without the comments React puts between its parts. */
export async function linkPage(slug: string, user = "alice", role = "member") {
  const res = await get(`/admin/links/${slug}`, await as(user, "shortkit", role));
  expect(res.status).toBe(200);
  return (await res.text()).replaceAll("<!-- -->", "");
}

/** Clicks are counted after the redirect is sent, so this waits for them. */
export const expectClicks = (slug: string, count: number, user = "alice") =>
  vi.waitFor(async () => expect(await linkPage(slug, user)).toContain(`全部で ${count}回`));

export const clearDatabase = () => env.DB.batch(["clicks", "links", "owners"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
