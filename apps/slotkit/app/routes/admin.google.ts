import { redirect } from "react-router";
import { notFound } from "../../src/form";
import { connect, googleClient, redirectUri, STATE_COOKIE, stateCookie, syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import type { Route } from "./+types/admin.google";

// Where Google sends the host back to. The page it redirects to words each error code.
export async function loader({ request, context: { env, ctx } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  const client = googleClient(env) ?? notFound();
  const query = new URL(request.url).searchParams;
  const state = new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([0-9a-f]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
  const refused = query.get("error");
  const error = !state || state !== query.get("state") ? "state"
    : refused !== null ? (refused === "access_denied" ? "denied" : "failed")
    : await connect(env.DB, client, host.id, query.get("code") ?? "", redirectUri(request));
  if (!error) ctx.waitUntil(syncBookings(env, host.id));
  return redirect(`/admin/calendars${error ? `?google=${error}` : ""}`, { headers: { "set-cookie": stateCookie(request, "", 0) } });
}
