import { Hono, type Context } from "hono";
import { createRequestHandler } from "react-router";
import { servePublicPage } from "../src/cache/public-page";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

const app = new Hono<{ Bindings: Env }>();

app.get("/healthz", (c) => c.text("ok"));

const render = (c: Context<{ Bindings: Env }>) =>
  requestHandler(c.req.raw, { cloudflare: { env: c.env, ctx: c.executionCtx } });

app.get("/", (c) => servePublicPage(c.req.raw, c.executionCtx, () => render(c)));

app.all("*", (c) => render(c));

export default app;
