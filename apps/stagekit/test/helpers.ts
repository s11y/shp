import { generateKeyPair, IDENTITY_HEADER, signIdentity, type Role, type Space } from "@shp/app-sdk";
import { env, exports } from "cloudflare:workers";
import { purgePublicPage } from "../src/cache/public-page";

export const base = "http://example.com";

// What the gateway would forward for a signed-in operator of this app.
export async function identityHeaders(role: Role = "owner", overrides: { now?: number; aud?: string; sub?: string; email?: string; space?: Space } = {}) {
  const token = await signIdentity(
    JSON.parse(env.TEST_IDENTITY_PRIVATE_KEY),
    { sub: overrides.sub ?? `user-${role}`, space: overrides.space, email: overrides.email ?? `${role}@example.com`, name: `Test ${role}`, role, aud: (overrides.aud ?? "stagekit") as never },
    overrides.now,
  );
  return { [IDENTITY_HEADER]: token };
}

export const ownerOf = (id: string) => ({ id, email: `${id}@example.com` });

export async function forgedIdentityHeaders() {
  const { privateKey } = await generateKeyPair();
  const token = await signIdentity(privateKey, { sub: "x", email: "x@example.com", name: "x", role: "owner", aud: "stagekit" as never });
  return { [IDENTITY_HEADER]: token };
}

export function get(path: string, headers: HeadersInit = {}) {
  return exports.default.fetch(`${base}${path}`, { redirect: "manual", headers });
}

export function post(path: string, fields: Record<string, string>, headers: HeadersInit = {}) {
  return exports.default.fetch(`${base}${path}`, { method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields) });
}

export async function resetDb() {
  await env.DB.batch(["feeds", "page_stats", "pages", "themes_settings", "studios"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await purgePublicPage(`${base}/`);
}
