import { parseManifest } from "@shp/app-sdk";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { createAuth } from "./auth/auth.ts";
import { consumeHandoff, issueHandoff } from "./auth/handoff.ts";
import { getSession } from "./auth/session.ts";
import { appHosts, apps, members } from "./db/schema.ts";
import { canAccess, isMemberRole } from "./domain/member.ts";
import type { GatewayEnv } from "./env.ts";
import { hostOf, isGatewayHost } from "./host.ts";

// Dashboard -> app admin without a second login. Cookies are host-only, so the gateway host cannot
// hand its session to an app host; it hands over a one-time token and the app host mints its own.
export const ssoRoutes = new Hono<{ Bindings: GatewayEnv }>();

async function loadApp(db: D1Database, appId: string) {
  const row = await drizzle(db).select({ id: apps.id, manifest: apps.manifest }).from(apps).where(eq(apps.id, appId)).get();
  return row ? { id: row.id, manifest: parseManifest(JSON.parse(row.manifest)) } : null;
}

ssoRoutes.get("/open/:appId", async (c) => {
  if (!isGatewayHost(c.env, c.req.raw)) return c.text("Not found", 404);
  const url = new URL(c.req.url);
  const session = await getSession(createAuth(c.env, url.origin), c.env.DB, c.req.raw.headers);
  if (!session) return c.redirect(`/_gateway/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`);
  const app = await loadApp(c.env.DB, c.req.param("appId"));
  if (!app || !app.manifest.admin) return c.text("Not found", 404);
  if (!session.role || !canAccess(app.manifest.access, session.role)) return c.text("Forbidden", 403);

  // Custom domains first, then subdomains; hostname breaks ties so the choice is stable.
  const host = await drizzle(c.env.DB)
    .select({ hostname: appHosts.hostname })
    .from(appHosts)
    .where(eq(appHosts.appId, app.id))
    .orderBy(asc(appHosts.kind), asc(appHosts.hostname))
    .get();
  if (!host) return c.text("Not found", 404);

  const token = await issueHandoff(c.env.DB, { userId: session.id, appId: app.id, hostname: host.hostname });
  const target = new URL(url);
  target.hostname = host.hostname;
  target.pathname = "/_gateway/sso";
  target.search = `?token=${token}`;
  return c.redirect(target.href, 303);
});

ssoRoutes.get("/sso", async (c) => {
  if (isGatewayHost(c.env, c.req.raw)) return c.text("Not found", 404);
  const url = new URL(c.req.url);
  const db = drizzle(c.env.DB);
  const host = await db
    .select({ appId: appHosts.appId, manifest: apps.manifest })
    .from(appHosts)
    .innerJoin(apps, eq(apps.id, appHosts.appId))
    .where(eq(appHosts.hostname, hostOf(c.req.raw)))
    .get();
  if (!host) return c.text("Not found", 404);
  const manifest = parseManifest(JSON.parse(host.manifest));
  const admin = manifest.admin ?? "/";

  const done = (res: Response) => {
    res.headers.set("cache-control", "no-store");
    res.headers.set("referrer-policy", "no-referrer");
    return res;
  };
  const toLogin = () => done(c.redirect(`/_gateway/login?next=${encodeURIComponent(admin)}`, 303));

  const token = c.req.query("token");
  const handoff = token ? await consumeHandoff(c.env.DB, token, hostOf(c.req.raw)) : null;
  if (!handoff || handoff.appId !== host.appId) return toLogin();

  const auth = createAuth(c.env, url.origin);
  const role = await db.select({ role: members.role }).from(members).where(eq(members.userId, handoff.userId)).get();
  if (!role || !isMemberRole(role.role) || !canAccess(manifest.access, role.role)) return done(c.text("Forbidden", 403));

  const existing = await getSession(auth, c.env.DB, c.req.raw.headers);
  const headers = new Headers({ location: admin });
  if (existing?.id !== handoff.userId) {
    const res = await auth.api.createHandoffSession({ body: { userId: handoff.userId }, headers: c.req.raw.headers, asResponse: true });
    if (!res.ok) return toLogin();
    for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  }
  return done(new Response(null, { status: 303, headers }));
});
