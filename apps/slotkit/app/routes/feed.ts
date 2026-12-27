import { notFound } from "../../src/form";
import { icsResponse } from "../../src/ics";
import { hostByFeedToken, upcomingBookings } from "../../src/store";
import { DAY } from "../../src/time";
import type { Route } from "./+types/feed";

// The host subscribes to this from their own calendar app.
export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const host = (await hostByFeedToken(env.DB, params.token.replace(/\.ics$/, ""))) ?? notFound();
  const bookings = await upcomingBookings(env.DB, host.id, Date.now() - 30 * DAY);
  return icsResponse(bookings.map((b) => ({
    ...b,
    title: b.guestName ? `${b.title}（${b.guestName}さん）` : b.title,
    description: [b.guestEmail, b.note].filter(Boolean).join("\n"),
  })));
}
