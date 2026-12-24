import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";

export const HOST = "a.apps.test";
export const base = `https://${HOST}`;
export const SETUP_TOKEN = "test-setup-token";
export const OWNER = { email: "admin@example.com", password: "correct-horse-1" };

export function get(path: string, cookie?: string, host = HOST) {
  return SELF.fetch(`https://${host}${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
}

export function post(path: string, fields: Record<string, string>, cookie?: string, host = HOST) {
  return SELF.fetch(`https://${host}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(fields),
  });
}

export async function resetDb() {
  await env.DB.batch(["session", "account", "members", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
}

export const setupOwner = () =>
  post("/_gateway/setup", { token: SETUP_TOKEN, ...OWNER, name: "Owner" });

export const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

// Signs in through the login form. Returns the cookie header value, or null on failure.
export async function login(email: string, password: string, host = HOST, next?: string): Promise<string | null> {
  const res = await post("/_gateway/login", { email, password, ...(next ? { next } : {}) }, undefined, host);
  return res.status === 302 ? cookieOf(res) : null;
}

export async function count(table: string) {
  return (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
}

export async function userId(email: string) {
  return (await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>())!.id;
}

export const ownerCount = () =>
  env.DB.prepare("SELECT count(*) AS n FROM members WHERE role = 'owner'").first<{ n: number }>().then((r) => r!.n);
