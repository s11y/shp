import { AppId, parseManifest } from "@shp/app-sdk";
import { Hono, type Context } from "hono";
import { AUTH_BASE_PATH, createAuth } from "./auth/auth.ts";
import { getSession } from "./auth/session.ts";
import { cancelSignup, completeSignup, googleClient, openSignup, type Signup } from "./auth/signup.ts";
import { renderPage } from "./document.tsx";
import type { RouteEnv } from "./env.ts";
import { field, sameOrigin } from "./form.ts";
import { SignupClosedPage, SignupPage, type GoogleButton } from "./pages.tsx";

// Sign-in with Google and the sign-up that follows it. They run on the gateway's own host, so that one
// callback URL is enough; /open then takes the person to the app's host.
export const signupRoutes = new Hono<RouteEnv>();

type Ctx = Context<RouteEnv>;

const originOf = (c: Ctx) => new URL(c.req.url).origin;
const notFound = (c: Ctx) => c.text("Not found", 404);

/** The app the person set out for: the one whose host this is, or the one named in the URL. */
const wantedApp = (c: Ctx): string | null => c.get("appId") ?? AppId.safeParse(c.req.query("app")).data ?? null;

const withApp = (path: string, app: string | null) => (app === null ? path : `${path}?app=${app}`);

/** The Google button of a login page, or null where it would lead nowhere: people who use it have a space of their own. */
export async function googleButton(c: Ctx): Promise<GoogleButton | null> {
  if (!googleClient(c.env)) return null;
  const app = wantedApp(c);
  if (app !== null) {
    const row = await c.env.DB.prepare("SELECT manifest FROM apps WHERE id = ?").bind(app).first<{ manifest: string }>();
    if (!row || !parseManifest(JSON.parse(row.manifest)).spaces) return null;
  }
  const signup = await openSignup(c.env.DB);
  const url = new URL(withApp("/_gateway/google", app), c.req.url);
  url.hostname = c.env.GATEWAY_HOST!;
  return { href: url.href, signUp: signup !== null && (app === null || app === signup.appId) };
}

signupRoutes.get("/google", async (c) => {
  const client = googleClient(c.env);
  if (!client || c.get("appId") !== null) return notFound(c);
  const app = wantedApp(c);
  const res = await createAuth(c.env, originOf(c), { ...client, signUp: false }).api.signInSocial({
    body: { provider: "google", callbackURL: withApp("/_gateway/signup", app), errorCallbackURL: withApp("/_gateway/login", app), disableRedirect: true },
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!res.ok) throw new Error(`Sign-in with Google did not start: ${res.status}`);
  const { url } = (await res.json()) as { url: string };
  const headers = new Headers({ location: url, "cache-control": "no-store" });
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
});

signupRoutes.get(`${AUTH_BASE_PATH.slice("/_gateway".length)}/callback/google`, async (c) => {
  const client = googleClient(c.env);
  if (!client || c.get("appId") !== null) return notFound(c);
  const signUp = (await openSignup(c.env.DB)) !== null;
  return createAuth(c.env, originOf(c), { ...client, signUp }).handler(c.req.raw);
});

const signupPage = (c: Ctx, { appName, termsUrl, privacyUrl, termsVersion }: Signup, person: { name: string; email: string }, error?: string) =>
  c.html(renderPage(c, <SignupPage {...{ appName, termsUrl, privacyUrl, termsVersion, person, error }} />));

// Everyone comes back from Google to here. Only those who are not members yet see the page.
signupRoutes.get("/signup", async (c) => {
  if (c.get("appId") !== null) return notFound(c);
  const session = await getSession(createAuth(c.env, originOf(c)), c.env.DB, c.req.raw.headers);
  const app = wantedApp(c);
  if (!session) return c.redirect(withApp("/_gateway/login", app));
  if (session.membership) return c.redirect(app !== null && session.membership.apps[app] ? `/_gateway/open/${app}` : "/_gateway/");
  const signup = await openSignup(c.env.DB);
  return signup ? signupPage(c, signup, session) : c.html(renderPage(c, <SignupClosedPage />));
});

signupRoutes.post("/signup", async (c) => {
  if (c.get("appId") !== null) return notFound(c);
  if (!sameOrigin(c.req.header("origin"), originOf(c))) return c.text("Forbidden", 403);
  const session = await getSession(createAuth(c.env, originOf(c)), c.env.DB, c.req.raw.headers);
  if (!session) return c.redirect("/_gateway/login", 303);
  if (session.membership) return c.redirect("/_gateway/", 303);
  const signup = await openSignup(c.env.DB);
  if (!signup) return c.html(renderPage(c, <SignupClosedPage />));
  // The terms may have changed while the page was open. What is recorded must be what was shown.
  if (field(await c.req.formData(), "termsVersion") !== signup.termsVersion) {
    return signupPage(c, signup, session, "利用規約が新しくなりました。もう一度確認してください");
  }
  await completeSignup(c.env.DB, session.id, signup);
  return c.redirect(`/_gateway/open/${signup.appId}`, 303);
});

signupRoutes.post("/signup/cancel", async (c) => {
  if (c.get("appId") !== null) return notFound(c);
  if (!sameOrigin(c.req.header("origin"), originOf(c))) return c.text("Forbidden", 403);
  const auth = createAuth(c.env, originOf(c));
  const session = await getSession(auth, c.env.DB, c.req.raw.headers);
  if (session?.membership) return c.redirect("/_gateway/", 303);
  const headers = new Headers({ location: "/_gateway/login" });
  if (session) {
    const res = await auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
    for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
    await cancelSignup(c.env.DB, session.id);
  }
  return new Response(null, { status: 303, headers });
});
