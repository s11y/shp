import { parseManifest } from "@shp/app-sdk";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono, type Context } from "hono";
import { createAuth } from "./auth/auth.ts";
import { consumeHandoff, issueHandoff } from "./auth/handoff.ts";
import { getSession, loadMembership } from "./auth/session.ts";
import { appHosts, apps } from "./db/schema.ts";
import { appAccess, type Membership } from "./domain/member.ts";
import type { RouteEnv } from "./env.ts";
import { hostOf, isGatewayHost } from "./host.ts";

// Between the gateway's host and an app's host without a second login. Cookies are host-only, so one
// host cannot hand its session to the other; it hands over a one-time token and the other mints its own.
export const ssoRoutes = new Hono<RouteEnv>();

const GATEWAY_SCREENS = ["/_gateway/", "/_gateway/members", "/_gateway/account"];

type Destination = { path: string; appId: string | null; admits: (membership: Membership) => boolean };

/** Where a token opened on this host leads, and who may go there. */
async function destinationOf(c: Context<RouteEnv>): Promise<Destination | null> {
  const appId = c.get("appId");
  if (appId === null) return { path: GATEWAY_SCREENS.find((path) => path === c.req.query("next")) ?? "/_gateway/", appId, admits: () => true };
  const app = await loadApp(c.env.DB, appId);
  return app && { path: app.manifest.admin ?? "/", appId, admits: (membership) => appAccess(app.manifest, membership) !== null };
}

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
  if (!session.membership || !appAccess(app.manifest, session.membership)) return c.text("Forbidden", 403);

  // Custom domains first, then subdomains; hostname breaks ties so the choice is stable.
  const host = await drizzle(c.env.DB)
    .select({ hostname: appHosts.hostname })
    .from(appHosts)
    .where(and(eq(appHosts.appId, app.id), eq(appHosts.publicOnly, false)))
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
  const destination = await destinationOf(c);
  if (!destination) return c.text("Not found", 404);

  const done = (res: Response) => {
    res.headers.set("cache-control", "no-store");
    res.headers.set("referrer-policy", "no-referrer");
    return res;
  };
  const toLogin = () => done(c.redirect(`/_gateway/login?next=${encodeURIComponent(destination.path)}`, 303));

  const token = c.req.query("token");
  const handoff = token ? await consumeHandoff(c.env.DB, token, hostOf(c.req.raw)) : null;
  if (!handoff || (destination.appId !== null && handoff.appId !== destination.appId)) return toLogin();

  const auth = createAuth(c.env, new URL(c.req.url).origin);
  const membership = await loadMembership(c.env.DB, handoff.userId);
  if (!membership || !destination.admits(membership)) return done(c.text("Forbidden", 403));

  const existing = await getSession(auth, c.env.DB, c.req.raw.headers);
  const headers = new Headers({ location: destination.path });
  if (existing?.id !== handoff.userId) {
    const res = await auth.api.createHandoffSession({ body: { userId: handoff.userId }, headers: c.req.raw.headers, asResponse: true });
    if (!res.ok) return toLogin();
    for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  }
  return done(new Response(null, { status: 303, headers }));
});
