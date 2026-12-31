import { Card, Empty, Page, PageHead } from "@shp/ui";
import { DailyChart, shortDate } from "@shp/ui/line-chart";
import { eq } from "drizzle-orm";
import { Link } from "react-router";
import { requireOperator } from "../../src/auth/operator";
import { createDb, getHomePage, getHourlyCounts } from "../../src/db/repo";
import { studios } from "../../src/db/schema";
import { clickRows, deviceRows, firstHour, sourceRows, summarize } from "../../src/domain/stats";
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
  const { daily, views, clicks, clicksByTarget, viewsBySource, viewsByDevice } = summarize(rows, { now, timeZone: studio!.timeZone, days });
  return {
    days,
    daily,
    views,
    clicks,
    sources: sourceRows(viewsBySource),
    devices: deviceRows(viewsByDevice),
    links: clickRows(clicksByTarget, page?.sections ?? [], snsLabel),
  };
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-white p-5">
      <dt className="text-[13px] text-soft">{label}</dt>
      <dd className="m-0 text-[28px] leading-tight font-bold">{value.toLocaleString("ja-JP")}</dd>
    </div>
  );
}

function CountTable({ name, unit, rows }: { name: string; unit: string; rows: { key: string; label: string; count: number }[] }) {
  if (rows.length === 0) return <Empty>まだありません</Empty>;
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead className="sr-only">
        <tr>
          <th scope="col">{name}</th>
          <th scope="col" className="w-20">
            {unit}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-fill first:border-t-0">
            <th scope="row" className="truncate py-2.5 pr-3 text-left font-normal">
              {row.label}
            </th>
            <td className="py-2.5 text-right font-semibold tabular-nums">{row.count.toLocaleString("ja-JP")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function AdminStats({ loaderData }: Route.ComponentProps) {
  const { days, daily, views, clicks, sources, devices, links } = loaderData;
  return (
    <Page>
      <PageHead title="アクセス">
        <nav aria-label="期間" className="flex gap-0.5 rounded-lg border border-edge bg-white p-0.5 text-[13px] font-semibold">
          {PERIODS.map((period) => (
            <Link
              key={period}
              to={`?days=${period}`}
              aria-current={period === days ? "page" : undefined}
              className={`ui-focus flex min-h-8 items-center rounded-md px-3.5 ${period === days ? "bg-ink text-white" : "text-soft hover:bg-ground"}`}
            >
              {period}日
            </Link>
          ))}
        </nav>
      </PageHead>

      <dl className="m-0 grid grid-cols-2 gap-4">
        <Total label="閲覧数" value={views} />
        <Total label="クリック数" value={clicks} />
      </dl>

      <Card id="h-daily" title="日ごとの閲覧数">
        <DailyChart days={daily.map(({ date, views }) => ({ date, count: views }))} />
        {/* The chart shows its values only to a pointer. This is for a screen reader. */}
        <ol className="ui-sr-only">{daily.map((day) => <li key={day.date}>{`${shortDate(day.date)} ${day.views.toLocaleString("ja-JP")}回`}</li>)}</ol>
      </Card>

      <Card
        id="h-sources"
        title="流入元"
        info="SNS のアプリからの閲覧は、どこから来たか分からないことがあります。プロフィールに載せる URL の最後に ?utm_source=instagram のように付けると、その SNS からの閲覧として数えます。使える名前は instagram、threads、facebook、x、tiktok、line、youtube です。"
      >
        <CountTable name="流入元" unit="閲覧数" rows={sources} />
      </Card>

      <Card id="h-devices" title="端末">
        <CountTable name="端末" unit="閲覧数" rows={devices} />
      </Card>

      <Card id="h-links" title="リンクごとのクリック数">
        <CountTable name="リンク" unit="クリック数" rows={links.map((row) => ({ key: row.target, label: row.label, count: row.clicks }))} />
      </Card>
    </Page>
  );
}
