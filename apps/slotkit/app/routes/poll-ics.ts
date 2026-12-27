import { notFound } from "../../src/form";
import { icsResponse } from "../../src/ics";
import { bookingOfPoll } from "../../src/store";
import type { Route } from "./+types/poll-ics";

export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const b = (await bookingOfPoll(env.DB, params.id)) ?? notFound();
  // The booking id stays private: it is the poll that these guests know.
  return icsResponse([{ start: b.start, end: b.end, id: params.id, title: b.title, location: b.location, description: "" }]);
}
