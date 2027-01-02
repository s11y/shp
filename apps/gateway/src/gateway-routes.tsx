import { Hono, type Context } from "hono";
import { AUTH_BASE_PATH, createAuth } from "./auth/auth.ts";
import { getSession, safeNext } from "./auth/session.ts";
import { createFirstOwner, hasOwner, isSetupTokenValid } from "./auth/setup.ts";
import { googleClient } from "./auth/signup.ts";
import { adminRoutes } from "./admin/routes.tsx";
import type { RouteEnv } from "./env.ts";
import { renderPage } from "./document.tsx";
import { ssoRoutes } from "./sso-routes.ts";
import { googleButton, signupRoutes } from "./signup-routes.tsx";
import { EMAIL, field, sameOrigin } from "./form.ts";
import { googleError, LoginPage, SetupGuidePage, SetupPage } from "./pages.tsx";

// Mounted at /_gateway after the caller has checked that the request host is in app_hosts.
export const gatewayRoutes = new Hono<RouteEnv>();

gatewayRoutes.route("/", adminRoutes);
gatewayRoutes.route("/", ssoRoutes);
gatewayRoutes.route("/", signupRoutes); // before the auth API: it answers Google's callback

const loginPage = async (c: Context<RouteEnv>, props: { next: string; email?: string; error?: string }) =>
  c.html(renderPage(c, <LoginPage {...props} google={await googleButton(c)} />));

gatewayRoutes.all(`${AUTH_BASE_PATH.slice("/_gateway".length)}/*`, (c) =>
  createAuth(c.env, new URL(c.req.url).origin).handler(c.req.raw),
);

gatewayRoutes.get("/login", async (c) => {
  const origin = new URL(c.req.url).origin;
  const next = safeNext(c.req.query("next"));
  if (!(await hasOwner(c.env.DB))) return c.redirect("/_gateway/setup");
  if (await getSession(createAuth(c.env, origin), c.env.DB, c.req.raw.headers)) return c.redirect(next);
  const error = c.req.query("error");
  return loginPage(c, { next, error: error && googleClient(c.env) ? googleError(error) : undefined });
});

gatewayRoutes.post("/login", async (c) => {
  const origin = new URL(c.req.url).origin;
  if (!sameOrigin(c.req.header("origin"), origin)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const next = safeNext(field(form, "next"));
  const email = field(form, "email").trim();
  const password = field(form, "password");
  if (!EMAIL.test(email) || !password) {
    return loginPage(c, { next, email, error: "メールアドレスの形式で入力してください" });
  }
  const res = await createAuth(c.env, origin).api.signInEmail({ body: { email, password }, headers: c.req.raw.headers, asResponse: true });
  if (!res.ok) {
    return loginPage(c, { next, email, error: "メールアドレスまたはパスワードが正しくありません" });
  }
  const headers = new Headers({ location: next });
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
});

gatewayRoutes.post("/logout", async (c) => {
  const origin = new URL(c.req.url).origin;
  if (!sameOrigin(c.req.header("origin"), origin)) return c.text("Forbidden", 403);
  const auth = createAuth(c.env, origin);
  const session = await getSession(auth, c.env.DB, c.req.raw.headers);
  const res = await auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
  // A handoff leaves a session on each host the person visited, so signing out of one host has to end them all.
  if (session) await c.env.DB.prepare("DELETE FROM session WHERE user_id = ?").bind(session.id).run();
  const headers = new Headers({ location: "/_gateway/login" });
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
});

gatewayRoutes.get("/setup", async (c) => {
  if (await hasOwner(c.env.DB)) return c.redirect("/_gateway/login");
  const token = c.req.query("token") ?? null;
  return c.html(renderPage(c, (await isSetupTokenValid(c.env.SETUP_TOKEN, token)) ? <SetupPage token={token!} /> : <SetupGuidePage />));
});

gatewayRoutes.post("/setup", async (c) => {
  const origin = new URL(c.req.url).origin;
  if (!sameOrigin(c.req.header("origin"), origin)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const token = field(form, "token");
  if (!(await isSetupTokenValid(c.env.SETUP_TOKEN, token))) return c.text("Forbidden", 403);
  const email = field(form, "email").trim();
  const password = field(form, "password");
  const name = field(form, "name").trim();
  const error = !EMAIL.test(email)
    ? "メールアドレスの形式で入力してください"
    : password.length < 8 || password.length > 128
      ? "パスワードは 8 文字以上 128 文字以内で入力してください"
      : name.length < 1 || name.length > 60
        ? "表示名は 1 文字以上 60 文字以内で入力してください"
        : null;
  if (error) return c.html(renderPage(c, <SetupPage token={token} email={email} name={name} error={error} />), 200);
  try {
    await createFirstOwner(c.env, origin, { email, password, name });
  } catch (e) {
    console.error(e);
    return c.html(renderPage(c, <SetupPage token={token} email={email} name={name} error="セットアップに失敗しました。入力内容を確認してもう一度お試しください" />), 200);
  }
  // Whether this call created the owner or lost the race, setup is over: sign in.
  return c.redirect("/_gateway/login");
});
