import { SPACE_PATH } from "@shp/app-sdk";
import { Hono, type Context } from "hono";
import { isbot } from "isbot";
import { createRequestHandler } from "react-router";
import { requireIdentity } from "../src/auth/operator";
import { browserRevalidates, purgePublicPage, servePublicPage } from "../src/cache/public-page";
import { createDb, deleteOwnStudio, recordHit } from "../src/db/repo";
import { Handle, pagePath, type PageAddress } from "../src/domain/handle";
import { ClickTarget, type Hit } from "../src/domain/stats";
import { visitOf } from "../src/domain/visit";
import { deleteImages } from "../src/storage/r2";

const serverBuild = () => import("virtual:react-router/server-build");
const requestHandler = createRequestHandler(serverBuild, import.meta.env.MODE);

const app = new Hono<{ Bindings: Env }>();

app.get("/healthz", (c) => c.text("ok"));

const render = (c: Context<{ Bindings: Env }>) =>
  requestHandler(c.req.raw, { cloudflare: { env: c.env, ctx: c.executionCtx } });

const fromBot = (request: Request) => isbot(request.headers.get("user-agent"));

const isPrefetch = (request: Request) =>
  ["sec-purpose", "purpose"].some((name) => request.headers.get(name)?.includes("prefetch"));

// Counting neither delays the response nor breaks it.
const count = (c: Context<{ Bindings: Env }>, address: PageAddress, hit: Hit) =>
  c.executionCtx.waitUntil(recordHit(createDb(c.env.DB), address, hit).catch((error) => console.error("failed to count a hit", error)));

async function servePage(c: Context<{ Bindings: Env }>, address: PageAddress) {
  // Counted before the cache, so that cache hits count too. Hono also routes HEAD here.
  const request = c.req.raw;
  if (request.method === "GET" && !fromBot(request) && !isPrefetch(request)) count(c, address, { kind: "view", ...visitOf(request) });
  const { assets } = await serverBuild();
  return servePublicPage(request, c.executionCtx, assets.version, () => render(c));
}

app.get("/", (c) => servePage(c, null));

// The same page as data. It carries the edge cache's max-age, which is not for browsers.
app.get("/_root.data", async (c) => browserRevalidates(await render(c)));

// `/<handle>` and its data. Everything else, `/admin` too, goes on to the routes below.
app.get("/:name", async (c, next) => {
  const name = new URL(c.req.url).pathname.slice(1);
  const handle = Handle.safeParse(name.replace(/\.data$/, ""));
  if (!handle.success) return next();
  return name === handle.data ? servePage(c, handle.data) : browserRevalidates(await render(c));
});

// The body is the clicked anchor's data-stat, sent with navigator.sendBeacon.
app.post("/api/click/:handle?", async (c) => {
  if (fromBot(c.req.raw)) return c.body(null, 204);
  const address = Handle.nullable().safeParse(c.req.param("handle") ?? null);
  const target = ClickTarget.safeParse(await c.req.text());
  if (!address.success || !target.success) return c.body(null, 400);
  count(c, address.data, { kind: "click", target: target.data });
  return c.body(null, 204);
});

// The gateway asks this before it deletes a person who has a page of their own.
app.delete(SPACE_PATH, async (c) => {
  const { MEDIA, DB } = c.env;
  const identity = await requireIdentity(c.req.raw, c.env).catch((refused: unknown) => {
    if (refused instanceof Response) return refused;
    throw refused;
  });
  if (identity instanceof Response) return identity;
  if (identity.space !== "own") return c.text("Forbidden", 403);
  const address = await deleteOwnStudio(DB, identity.sub, (keys) => deleteImages(MEDIA, keys));
  if (address) await purgePublicPage(new URL(pagePath(address), c.req.url));
  return c.body(null, 204);
});

app.all("*", (c) => render(c));

export default app;
