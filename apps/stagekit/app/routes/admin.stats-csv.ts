import { requireOperator } from "../../src/auth/operator";
import { createDb, getDailyCounts, getHomePage } from "../../src/db/repo";
import { toCsv } from "../../src/domain/csv";
import { periodOf } from "../../src/domain/period";
import { csvRows } from "../../src/domain/stats";
import { snsLabel } from "../storefront/icons";
import type { Route } from "./+types/admin.stats-csv";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requireOperator(request, env);
  const db = createDb(env.DB);
  const [page, { days, rows }] = await Promise.all([getHomePage(db, studioId), getDailyCounts(db, studioId, periodOf(request))]);
  return new Response(toCsv(csvRows(rows, page?.sections ?? [], snsLabel)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="stagekit_${days[0]!.date}_${days.at(-1)!.date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
