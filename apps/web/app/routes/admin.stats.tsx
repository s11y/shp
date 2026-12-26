import { eq } from "drizzle-orm";
import { Link } from "react-router";
import { requireOperator } from "../../src/auth/operator";
import { createDb, getHomePage, getHourlyCounts } from "../../src/db/repo";
import { studios } from "../../src/db/schema";
import { clickRows, firstHour, summarize } from "../../src/domain/stats";
import { LineChart } from "../admin/line-chart";
import { Card, focusRing } from "../admin/ui";
import { snsLabel } from "../storefront/icons";
import type { Route } from "./+types/admin.stats";

const PERIODS = [7, 30] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requireOperator(request, env);
  const db = createDb(env.DB);
  const days = new URL(request.url).searchParams.get("days") === "7" ? 7 : 30;
  const now = Date.now();
  const [[studio], page, rows] = await Promise.all([
    db.select({ timeZone: studios.timezone }).from(studios).where(eq(studios.id, studioId)),
    getHomePage(db, studioId),
    getHourlyCounts(db, firstHour(now, days)),
  ]);
  const { daily, views, clicks, clicksByTarget } = summarize(rows, { now, timeZone: studio!.timeZone, days });
  return { days, daily, views, clicks, links: clickRows(clicksByTarget, page?.sections ?? [], snsLabel) };
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-[#e5e5e5] bg-white p-5">
      <dt className="text-[13px] text-[#555555]">{label}</dt>
      <dd className="m-0 text-[28px] leading-tight font-bold">{value.toLocaleString("ja-JP")}</dd>
    </div>
  );
}

// "2026-12-05" -> "12/5". The date is already a local day, so no time zone applies.
const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");

export default function AdminStats({ loaderData }: Route.ComponentProps) {
  const { days, daily, views, clicks, links } = loaderData;
  return (
    <div className="flex max-w-180 flex-col gap-4">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[22px] font-bold">アクセス</h1>
        <nav aria-label="期間" className="flex gap-0.5 rounded-lg border border-[#d4d4d4] bg-white p-0.5 text-[13px] font-semibold">
          {PERIODS.map((period) => (
            <Link
              key={period}
              to={`?days=${period}`}
              aria-current={period === days ? "page" : undefined}
              className={`flex min-h-8 items-center rounded-md px-3.5 ${period === days ? "bg-[#111111] text-white" : "text-[#555555] hover:bg-[#f5f5f5]"} ${focusRing}`}
            >
              {period}日
            </Link>
          ))}
        </nav>
      </header>

      <dl className="m-0 grid grid-cols-2 gap-4">
        <Total label="閲覧数" value={views} />
        <Total label="クリック数" value={clicks} />
      </dl>

      <Card id="h-daily" title="日ごとの閲覧数">
        {/* Today is still being counted, so its point is named rather than dated. */}
        <LineChart key={days} points={daily.map((d, i) => ({ label: i === daily.length - 1 ? "今日" : shortDate(d.date), value: d.views }))} />
        <details className="text-[13px]">
          <summary className={`w-fit cursor-pointer rounded text-[#555555] ${focusRing}`}>数字で見る</summary>
          {/* Newest first, so that today needs no scrolling. */}
          <ol className="m-0 mt-2 flex list-none flex-col p-0 tabular-nums">
            {[...daily].reverse().map((day) => (
              <li key={day.date} className="flex justify-between border-t border-[#eeeeee] py-1.5 first:border-t-0">
                <time dateTime={day.date} className="text-[#555555]">
                  {shortDate(day.date)}
                </time>
                <span>{day.views.toLocaleString("ja-JP")}</span>
              </li>
            ))}
          </ol>
        </details>
      </Card>

      <Card id="h-links" title="リンクごとのクリック数">
        <table className="w-full table-fixed border-collapse text-sm">
          <thead className="sr-only">
            <tr>
              <th scope="col">リンク</th>
              <th scope="col" className="w-20">
                クリック数
              </th>
            </tr>
          </thead>
          <tbody>
            {links.map((row) => (
              <tr key={row.target} className="border-t border-[#eeeeee] first:border-t-0">
                <th scope="row" className="truncate py-2.5 pr-3 text-left font-normal">
                  {row.label}
                </th>
                <td className="py-2.5 text-right font-semibold tabular-nums">{row.clicks.toLocaleString("ja-JP")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
