import { notFound } from "../../src/form";
import { icsResponse } from "../../src/ics";
import { bookingById } from "../../src/store";
import type { Route } from "./+types/booking-ics";

export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const b = await bookingById(env.DB, params.id);
  if (!b || b.pollId || b.cancelledAt !== null) notFound();
  return icsResponse([{ ...b, title: `${b.title}（${b.hostName}）`, description: "" }]);
}
