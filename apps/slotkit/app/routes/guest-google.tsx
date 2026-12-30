import { useEffect } from "react";
import { data, redirect } from "react-router";
import { notFound } from "../../src/form";
import { guestAuthUrl } from "../../src/google";
import { googleClient, newState } from "../../src/google-sync";
import { guestRedirectUri, guestStateCookie, readGuestBusy, readGuestState } from "../../src/guest-google";
import { pageBySlug } from "../../src/store";
import { saveGuestBusy } from "../guest-busy";
import type { Route } from "./+types/guest-google";

/** Sends the guest of a booking page to Google. */
export async function action({ request, context: { env } }: Route.ActionArgs) {
  const client = googleClient(env) ?? notFound();
  const page = (await pageBySlug(env.DB, String((await request.formData()).get("slug")))) ?? notFound();
  const state = newState();
  return redirect(guestAuthUrl(client, guestRedirectUri(request), state), { headers: { "set-cookie": guestStateCookie(request, { state, slug: page.slug }) } });
}

/** Where Google sends the guest back to. The booking page words each error code. */
export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const client = googleClient(env) ?? notFound();
  const sent = readGuestState(request) ?? notFound();
  const query = new URL(request.url).searchParams;
  const refused = query.get("error");
  const result = sent.state !== query.get("state") ? { error: "state" }
    : refused !== null ? { error: refused === "access_denied" ? "denied" : "failed" }
    : await readGuestBusy(client, query.get("code") ?? "", guestRedirectUri(request), Date.now());
  const headers = { "set-cookie": guestStateCookie(request, null), "cache-control": "no-store" };
  if ("error" in result) return redirect(`/b/${sent.slug}?google=${result.error}`, { headers });
  return data({ busy: result.busy, back: `/b/${sent.slug}` }, { headers });
}

export const headers = ({ loaderHeaders }: Route.HeadersArgs) => loaderHeaders;

/** Hands the busy times to the browser and goes back to the booking page. */
export default function GuestGoogle({ loaderData: { busy, back } }: Route.ComponentProps) {
  useEffect(() => {
    // Replaces this address, which holds a used code.
    location.replace(saveGuestBusy(busy) ? back : `${back}?google=failed`);
  }, [busy, back]);
  return (
    <main className="guest narrow">
      <title>slotkit</title>
      <p role="status">空いている時間を確かめています…</p>
    </main>
  );
}
