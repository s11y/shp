import { isbot } from "isbot";
import { redirect } from "react-router";
import { notFound } from "../../src/form";
import { Slug } from "../../src/link";
import { countClick, destinationOf } from "../../src/store";
import type { Route } from "./+types/redirect";

/** A person opening the link, not a bot reading it or a browser fetching it ahead. */
const isClick = ({ method, headers }: Request) =>
  method !== "HEAD" && !isbot(headers.get("user-agent")) && !/prefetch/.test(`${headers.get("sec-purpose")} ${headers.get("purpose")}`);

export async function loader({ request, params, context: { env, ctx } }: Route.LoaderArgs) {
  const slug = Slug.safeParse(params.slug).data ?? notFound();
  const url = (await destinationOf(env.DB, slug)) ?? notFound();
  // The visitor does not wait for the count, and gets there even if it fails.
  if (isClick(request)) ctx.waitUntil(countClick(env.DB, slug, Date.now()).catch((error: unknown) => console.error(error)));
  // Never cached: the destination can be changed, and every click is counted.
  return redirect(url, { headers: { "cache-control": "no-store" } });
}

// Only there so that a missing link shows the "not found" page.
export default function Redirect() {
  return null;
}
