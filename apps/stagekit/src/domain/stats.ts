import { z } from "zod";
import { SNS_PLATFORMS, type Block, type Section, type SnsPlatform } from "./section";
import { DEVICES, SOURCES, type Device, type Source, type Visit } from "./visit";

// What a click counts against. The themes put it on each anchor as `data-stat`.
// The id is the link block's id, which the admin makes with crypto.randomUUID().
export const ClickTarget = z.union([
  z.templateLiteral(["link:", z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)]),
  z.enum(SNS_PLATFORMS.map((platform) => `sns:${platform}` as const)),
]);
export type ClickTarget = z.infer<typeof ClickTarget>;

export type Hit = ({ kind: "view" } & Visit) | { kind: "click"; target: ClickTarget };

// The hits of one kind, target, source and device in one local day.
// "" is a click, or a view from before stagekit recorded where views come from.
export type DailyCount = { date: string; kind: Hit["kind"]; target: string; source: Source | ""; device: Device | ""; count: number };

export type StatsSummary = {
  // Every local day of the period, oldest first, as YYYY-MM-DD.
  daily: { date: string; views: number }[];
  views: number;
  clicks: number;
  clicksByTarget: Map<string, number>;
  viewsBySource: Map<Source | "", number>;
  viewsByDevice: Map<Device | "", number>;
};

const add = <K>(counts: Map<K, number>, key: K, count: number) => counts.set(key, (counts.get(key) ?? 0) + count);

export function summarize(days: readonly { date: string }[], rows: readonly DailyCount[]): StatsSummary {
  const viewsByDate = new Map(days.map(({ date }) => [date, 0]));
  const clicksByTarget: StatsSummary["clicksByTarget"] = new Map();
  const viewsBySource: StatsSummary["viewsBySource"] = new Map();
  const viewsByDevice: StatsSummary["viewsByDevice"] = new Map();
  let views = 0;
  let clicks = 0;
  for (const row of rows) {
    if (row.kind === "view") {
      add(viewsByDate, row.date, row.count);
      views += row.count;
      add(viewsBySource, row.source, row.count);
      add(viewsByDevice, row.device, row.count);
    } else {
      add(clicksByTarget, row.target, row.count);
      clicks += row.count;
    }
  }
  return { daily: [...viewsByDate].map(([date, count]) => ({ date, views: count })), views, clicks, clicksByTarget, viewsBySource, viewsByDevice };
}

// The views of each month that has one of the days, as YYYY-MM.
export function monthly(daily: StatsSummary["daily"]): { month: string; views: number }[] {
  const months = new Map<string, number>();
  for (const { date, views } of daily) add(months, date.slice(0, 7), views);
  return [...months].map(([month, views]) => ({ month, views }));
}

export type ClickRow = { target: string; label: string; clicks: number };

const shortUrl = (url: string) => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

// The links a block holds, by the id their clicks count against, and what the stats screen calls each.
function clickLabels(block: Block): [id: string, label: string][] {
  switch (block.kind) {
    case "link":
      return [[block.id, block.label]];
    case "group":
      return block.links.flatMap(clickLabels);
    case "map":
      return [[block.id, `${block.label ?? block.query}（経路）`]];
    case "feed":
      return [[block.id, `記事（${shortUrl(block.url)}）`]];
    // A slide has no name of its own: its place in the block and where it leads tell it apart.
    case "slides":
    case "gallery":
      return block.slides.flatMap((slide, i): [string, string][] =>
        slide.url ? [[slide.id, `${block.kind === "slides" ? "スライド" : "写真"} ${i + 1}（${shortUrl(slide.url)}）`]] : [],
      );
    case "heading":
    case "text":
    case "faq":
    // Clicks inside another site's iframe are not visible to the page.
    case "embed":
      return [];
  }
}

// What the stats call each link and SNS service now on the page, by click target, in page order.
function targetLabels(sections: Section[], snsName: (platform: SnsPlatform) => string): Map<string, string> {
  const labels = new Map<string, string>();
  for (const section of sections) {
    if (section.type === "blocks") {
      for (const [id, label] of section.blocks.flatMap(clickLabels)) labels.set(`link:${id}`, label);
    }
    // Two accounts on one service share a target, and so a row.
    if (section.type === "sns") for (const { platform } of section.accounts) labels.set(`sns:${platform}`, snsName(platform));
  }
  return labels;
}

const DELETED_LINK = "削除したリンク";

// One row per link and SNS service now on the page, in page order. Clicks on anything no longer there
// add up in one last row, which only exists when there are some.
export function clickRows(clicksByTarget: ReadonlyMap<string, number>, sections: Section[], snsName: (platform: SnsPlatform) => string): ClickRow[] {
  const labels = targetLabels(sections, snsName);
  const rows = [...labels].map(([target, label]) => ({ target, label, clicks: clicksByTarget.get(target) ?? 0 }));
  const deleted = [...clicksByTarget].reduce((sum, [target, count]) => (labels.has(target) ? sum : sum + count), 0);
  return deleted > 0 ? [...rows, { target: "", label: DELETED_LINK, clicks: deleted }] : rows;
}

const SOURCE_LABELS: Record<Source, string> = {
  instagram: "Instagram",
  threads: "Threads",
  facebook: "Facebook",
  x: "X",
  tiktok: "TikTok",
  line: "LINE",
  youtube: "YouTube",
  google: "Google",
  yahoo: "Yahoo!",
  bing: "Bing",
  other: "その他のサイト",
  direct: "直接・不明",
};
const DEVICE_LABELS: Record<Device, string> = { mobile: "スマートフォン", tablet: "タブレット", desktop: "パソコン" };

const BEFORE_RECORDING = "記録を始める前";

// One row per name that has views, most first. Views from before the recording started go last.
function viewRows<K extends string>(views: ReadonlyMap<K | "", number>, names: readonly K[], labels: Record<K, string>): { key: string; label: string; count: number }[] {
  const rows = names.map((key) => ({ key, label: labels[key], count: views.get(key) ?? 0 })).sort((a, b) => b.count - a.count);
  return [...rows, { key: "", label: BEFORE_RECORDING, count: views.get("") ?? 0 }].filter((row) => row.count > 0);
}

export const sourceRows = (views: StatsSummary["viewsBySource"]) => viewRows(views, SOURCES, SOURCE_LABELS);
export const deviceRows = (views: StatsSummary["viewsByDevice"]) => viewRows(views, DEVICES, DEVICE_LABELS);

// The counts of the period with a heading row, for a spreadsheet. Every row is one count, so any column can be summed by.
export function csvRows(rows: readonly DailyCount[], sections: Section[], snsName: (platform: SnsPlatform) => string): (string | number)[][] {
  const labels = targetLabels(sections, snsName);
  const deletedByDate = new Map<string, number>();
  const table: (string | number)[][] = [];
  for (const { date, kind, target, source, device, count } of rows) {
    if (kind === "view") {
      table.push([date, "閲覧", "", source ? SOURCE_LABELS[source] : BEFORE_RECORDING, device ? DEVICE_LABELS[device] : BEFORE_RECORDING, count]);
    } else {
      const label = labels.get(target);
      if (label === undefined) add(deletedByDate, date, count);
      else table.push([date, "クリック", label, "", "", count]);
    }
  }
  for (const [date, count] of deletedByDate) table.push([date, "クリック", DELETED_LINK, "", "", count]);
  return [["日付", "種類", "リンク", "流入元", "端末", "件数"], ...table.sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0))];
}
