import { buttonClass, Card, Empty, Icon, ICONS, Page, PageHead } from "@shp/ui";
import { DailyChart, LineChart, shortDate } from "@shp/ui/line-chart";
import { Link } from "react-router";
import { requireOperator } from "../../src/auth/operator";
import { createDb, getDailyCounts, getHomePage } from "../../src/db/repo";
import { PERIODS, periodOf, type Period } from "../../src/domain/period";
import { clickRows, deviceRows, monthly, sourceRows, summarize } from "../../src/domain/stats";
import { snsLabel } from "../storefront/icons";
import type { Route } from "./+types/admin.stats";

const periodLabel = (period: Period) => (period === "all" ? "全期間" : period === 365 ? "1年" : `${period}日`);

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requireOperator(request, env);
  const db = createDb(env.DB);
  const period = periodOf(request);
  const [page, { days, rows }] = await Promise.all([getHomePage(db, studioId), getDailyCounts(db, studioId, period)]);
  const { daily, views, clicks, clicksByTarget, viewsBySource, viewsByDevice } = summarize(days, rows);
  return {
    period,
    // More days than this are too many to tell apart in the chart.
    chart: daily.length > 365 ? { unit: "month" as const, months: monthly(daily) } : { unit: "day" as const, days: daily },
    views,
    clicks,
    sources: sourceRows(viewsBySource),
    devices: deviceRows(viewsByDevice),
    links: clickRows(clicksByTarget, page?.sections ?? [], snsLabel),
  };
}

function ViewsChart({ chart }: Pick<Route.ComponentProps["loaderData"], "chart">) {
  // The chart shows its values only to a pointer. The list is for a screen reader.
  if (chart.unit === "day") {
    return (
      <Card id="h-views" title="日ごとの閲覧数">
        <DailyChart days={chart.days.map(({ date, views }) => ({ date, count: views }))} />
        <ol className="ui-sr-only">{chart.days.map((day) => <li key={day.date}>{`${shortDate(day.date)} ${day.views.toLocaleString("ja-JP")}回`}</li>)}</ol>
      </Card>
    );
  }
  const months = chart.months.map(({ month, views }) => ({ label: month.split("-").map(Number).join("/"), value: views }));
  return (
    <Card id="h-views" title="月ごとの閲覧数">
      <LineChart maxLabels={5} points={months.map((month, i) => (i === months.length - 1 ? { ...month, label: "今月" } : month))} />
      <ol className="ui-sr-only">{months.map((month) => <li key={month.label}>{`${month.label} ${month.value.toLocaleString("ja-JP")}回`}</li>)}</ol>
    </Card>
  );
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
  const { period, chart, views, clicks, sources, devices, links } = loaderData;
  return (
    <Page>
      <PageHead title="アクセス">
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="期間" className="flex gap-0.5 rounded-lg border border-edge bg-white p-0.5 text-[13px] font-semibold">
            {PERIODS.map((option) => (
              <Link
                key={option}
                to={`?days=${option}`}
                aria-current={option === period ? "page" : undefined}
                className={`ui-focus flex min-h-8 items-center rounded-md px-2 sm:px-3.5 ${option === period ? "bg-ink text-white" : "text-soft hover:bg-ground"}`}
              >
                {periodLabel(option)}
              </Link>
            ))}
          </nav>
          <a className={buttonClass()} href={`/admin/stats.csv?days=${period}`} download>
            <Icon d={ICONS.download} />
            CSV
          </a>
        </div>
      </PageHead>

      <dl className="m-0 grid grid-cols-2 gap-4">
        <Total label="閲覧数" value={views} />
        <Total label="クリック数" value={clicks} />
      </dl>

      <ViewsChart key={period} chart={chart} />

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
