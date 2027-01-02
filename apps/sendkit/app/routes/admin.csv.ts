import { requireOperator } from "../../src/host";
import { allSubscribers } from "../../src/store";
import type { Route } from "./+types/admin.csv";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  const rows = (await allSubscribers(env.DB)).map((s) => [s.email, s.status, s.source, s.confirmedAt ? new Date(s.confirmedAt).toISOString() : ""].join(","));
  return new Response(["email,status,source,confirmed_at", ...rows, ""].join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="subscribers.csv"', "cache-control": "no-store" },
  });
}
