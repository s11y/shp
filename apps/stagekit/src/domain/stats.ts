import { z } from "zod";
import { SNS_PLATFORMS, type Block, type Section, type SnsPlatform } from "./section";

// What a click counts against. The themes put it on each anchor as `data-stat`.
// The id is the link block's id, which the admin makes with crypto.randomUUID().
export const ClickTarget = z.union([
  z.templateLiteral(["link:", z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)]),
  z.enum(SNS_PLATFORMS.map((platform) => `sns:${platform}` as const)),
]);
export type ClickTarget = z.infer<typeof ClickTarget>;

export type Hit = { kind: "view" } | { kind: "click"; target: ClickTarget };

// One stored counter: the hits of one kind and target in one UTC hour.
export type HourlyCount = { hour: number; kind: Hit["kind"]; target: string; count: number };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const epochHour = (ms: number) => Math.floor(ms / HOUR_MS);

// The earliest hour that can fall in the last `days` local days, in any time zone.
export const firstHour = (now: number, days: number) => epochHour(now - (days + 1) * DAY_MS);

export type StatsSummary = {
  // Every local day of the period, oldest first, as YYYY-MM-DD.
  daily: { date: string; views: number }[];
  views: number;
  clicks: number;
  clicksByTarget: Map<string, number>;
};

// An hour belongs to the local day it starts in. That is exact for time zones on whole hours.
export function summarize(rows: HourlyCount[], { now, timeZone, days }: { now: number; timeZone: string; days: number }): StatsSummary {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const localDate = (ms: number) => {
    const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };

  // Calendar arithmetic on the date itself, so a 23 or 25 hour day does not skip or repeat one.
  const today = Date.parse(localDate(now));
  const viewsByDate = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) viewsByDate.set(new Date(today - i * DAY_MS).toISOString().slice(0, 10), 0);

  const clicksByTarget = new Map<string, number>();
  let views = 0;
  let clicks = 0;
  for (const row of rows) {
    const date = localDate(row.hour * HOUR_MS);
    const soFar = viewsByDate.get(date);
    if (soFar === undefined) continue;
    if (row.kind === "view") {
      viewsByDate.set(date, soFar + row.count);
      views += row.count;
    } else {
      clicksByTarget.set(row.target, (clicksByTarget.get(row.target) ?? 0) + row.count);
      clicks += row.count;
    }
  }
  return { daily: [...viewsByDate].map(([date, count]) => ({ date, views: count })), views, clicks, clicksByTarget };
}

export type ClickRow = { target: string; label: string; clicks: number };

// The links a block holds, by the id their clicks count against, and what the stats screen calls each.
function clickLabels(block: Block): [id: string, label: string][] {
  switch (block.kind) {
    case "link":
      return [[block.id, block.label]];
    // A slide has no name of its own: its place in the block and where it leads tell it apart.
    case "slides":
    case "gallery":
      return block.slides.flatMap((slide, i): [string, string][] =>
        slide.url ? [[slide.id, `${block.kind === "slides" ? "スライド" : "写真"} ${i + 1}（${slide.url.replace(/^https?:\/\//i, "").replace(/\/$/, "")}）`]] : [],
      );
    case "heading":
    case "text":
    // Clicks inside another site's iframe are not visible to the page.
    case "embed":
      return [];
  }
}

// One row per link and SNS service now on the page, in page order. Clicks on anything no longer there
// add up in one last row, which only exists when there are some.
export function clickRows(clicksByTarget: ReadonlyMap<string, number>, sections: Section[], snsName: (platform: SnsPlatform) => string): ClickRow[] {
  const labels = new Map<string, string>();
  for (const section of sections) {
    if (section.type === "blocks") {
      for (const [id, label] of section.blocks.flatMap(clickLabels)) labels.set(`link:${id}`, label);
    }
    // Two accounts on one service share a target, and so a row.
    if (section.type === "sns") for (const { platform } of section.accounts) labels.set(`sns:${platform}`, snsName(platform));
  }
  const rows = [...labels].map(([target, label]) => ({ target, label, clicks: clicksByTarget.get(target) ?? 0 }));
  const deleted = [...clicksByTarget].reduce((sum, [target, count]) => (labels.has(target) ? sum : sum + count), 0);
  return deleted > 0 ? [...rows, { target: "", label: "削除したリンク", clicks: deleted }] : rows;
}
