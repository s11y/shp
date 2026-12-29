import { bindingName, IDENTITY_HEADER, parseManifest, signIdentity } from "@shp/app-sdk";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createAuth } from "./auth/auth.ts";
import { dropGatewayCookies, stripGatewayCookies } from "./auth/cookies.ts";
import { getSession } from "./auth/session.ts";
import { appHosts, apps } from "./db/schema.ts";
import { appRole } from "./domain/member.ts";
import type { RouteEnv } from "./env.ts";
import { hostOf, isGatewayHost } from "./host.ts";
import { gatewayRoutes } from "./gateway-routes.tsx";
import { isProtectedPath, MalformedPathError } from "./path.ts";

const app = new Hono<RouteEnv>({ strict: false });

async function appForHost(db: D1Database, request: Request) {
  return drizzle(db)
    .select({ id: apps.id, manifest: apps.manifest })
    .from(appHosts)
    .innerJoin(apps, eq(apps.id, appHosts.appId))
    .where(eq(appHosts.hostname, hostOf(request)))
    .get();
}

function stripShpHeaders(headers: Headers): Headers {
  const out = new Headers(headers);
  for (const name of [...out.keys()]) {
    if (name.toLowerCase().startsWith("x-shp-")) out.delete(name);
  }
  stripGatewayCookies(out);
  return out;
}

app.use("*", async (c, next) => {
  if (!c.env.GATEWAY_HOST || hostOf(c.req.raw) !== c.env.GATEWAY_OLD_HOST) return next();
  const target = new URL(c.req.url);
  target.hostname = c.env.GATEWAY_HOST;
  return c.redirect(target.href);
});

app.get("/_gateway/healthz", (c) => c.text("ok"));

// Gateway pages and the auth API answer only on the gateway's own host and on hosts registered in
// app_hosts, so Better Auth's baseURL and trusted origin can never be an arbitrary Host header.
app.all("/_gateway/*", async (c, next) => {
  const app = isGatewayHost(c.env, c.req.raw) ? null : await appForHost(c.env.DB, c.req.raw);
  if (app === undefined) return c.text("Not found", 404);
  c.set("appId", app && app.id);
  await next();
});
app.route("/_gateway", gatewayRoutes);
app.all("/_gateway/*", (c) => c.text("Not found", 404));

app.all("*", async (c) => {
  if (isGatewayHost(c.env, c.req.raw)) return c.req.path === "/" ? c.redirect("/_gateway/") : c.text("Not found", 404);
  const row = await appForHost(c.env.DB, c.req.raw);
  if (!row) return c.text("Not found", 404);

  const fetcher = c.env[bindingName(row.id)] as Fetcher | undefined;
  if (!fetcher || typeof fetcher.fetch !== "function") {
    return c.text(`App "${row.id}" is installed but has no service binding`, 502);
  }

  const manifest = parseManifest(JSON.parse(row.manifest));
  const url = new URL(c.req.url);
  let isProtected: boolean;
  try {
    isProtected = isProtectedPath(url.pathname, manifest.protected);
  } catch (e) {
    if (e instanceof MalformedPathError) return c.text("Bad request", 400);
    throw e;
  }

  const original = c.req.raw;
  const headers = stripShpHeaders(original.headers);

  if (isProtected) {
    const operator = await getSession(createAuth(c.env, url.origin), c.env.DB, original.headers);
    if (!operator) {
      if (original.method === "GET" || original.method === "HEAD") {
        const next = encodeURIComponent(url.pathname + url.search);
        return c.redirect(`/_gateway/login?next=${next}`);
      }
      return c.text("Unauthorized", 401);
    }
    const role = operator.membership && appRole(manifest, operator.membership);
    if (!role) return c.text("Forbidden", 403);
    const token = await signIdentity(JSON.parse(c.env.IDENTITY_PRIVATE_KEY), {
      sub: operator.id,
      email: operator.email,
      name: operator.name,
      role,
      aud: manifest.id,
    });
    headers.set(IDENTITY_HEADER, token);
  }

  const res = await fetcher.fetch(new Request(original, { headers }));
  const out = new Response(res.body, res);
  dropGatewayCookies(out.headers);
  return out;
}
);

export default app;
