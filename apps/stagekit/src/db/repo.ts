import { and, eq, isNotNull, isNull, min, sql } from "drizzle-orm";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { FeedItem } from "../domain/feed";
import { feedUrls, Sections, type Section } from "../domain/section";
import { Handle, SHARED_HANDLE, type PageAddress } from "../domain/handle";
import { epochHour } from "../domain/hour";
import { localDays, type LocalDay, type Period } from "../domain/period";
import type { DailyCount, Hit } from "../domain/stats";
import { DEFAULT_THEME, ThemeChoice, ThemeKey, ThemeSettings } from "../domain/theme";
import { Tracking } from "../domain/tracking";
import * as schema from "./schema";

export type Db = DrizzleD1Database<typeof schema>;

export function createDb(d1: D1Database): Db {
  return drizzle(d1, { schema });
}

export type Studio = typeof schema.studios.$inferSelect;

export type Page = {
  id: string;
  studioId: string;
  slug: string;
  title: string;
  sections: Section[];
  publishedAt: Date | null;
};

export type ThemeRecord = ThemeChoice & { studioId: string };

// Pages and theme settings are reachable only through the functions below, and every one of
// them takes studioId. Sections and theme settings are validated with Zod on write and on read.

export async function createStudio(
  db: Db,
  input: { handle: string; name: string; timezone?: string; ownerId?: string },
): Promise<Studio> {
  const [row] = await db
    .insert(schema.studios)
    .values({ id: crypto.randomUUID(), ...input })
    .returning();
  return row!;
}

const isAt = (address: PageAddress) =>
  address === null ? isNull(schema.studios.ownerId) : and(eq(schema.studios.handle, address), isNotNull(schema.studios.ownerId));

export async function getStudioAt(db: Db, address: PageAddress): Promise<Studio | null> {
  const [row] = await db.select().from(schema.studios).where(isAt(address)).limit(1);
  return row ?? null;
}

function toPage(row: typeof schema.pages.$inferSelect): Page {
  return {
    id: row.id,
    studioId: row.studioId,
    slug: row.slug,
    title: row.title,
    sections: Sections.parse(row.sections),
    publishedAt: row.publishedAt,
  };
}

export async function createPage(
  db: Db,
  studioId: string,
  input: { slug?: string; title: string; sections: Section[]; publishedAt?: Date | null },
): Promise<Page> {
  const sections = Sections.parse(input.sections);
  const [row] = await db
    .insert(schema.pages)
    .values({
      id: crypto.randomUUID(),
      studioId,
      slug: input.slug ?? "",
      title: input.title,
      sections,
      publishedAt: input.publishedAt ?? null,
    })
    .returning();
  return toPage(row!);
}

export async function getPage(db: Db, studioId: string, slug: string): Promise<Page | null> {
  const [row] = await db
    .select()
    .from(schema.pages)
    .where(and(eq(schema.pages.studioId, studioId), eq(schema.pages.slug, slug)));
  return row ? toPage(row) : null;
}

export function getHomePage(db: Db, studioId: string): Promise<Page | null> {
  return getPage(db, studioId, "");
}

export async function savePageSections(
  db: Db,
  studioId: string,
  slug: string,
  sections: Section[],
): Promise<Page | null> {
  const [row] = await updateSections(db, studioId, slug, sections);
  if (!row) return null;
  await deleteUnusedFeeds(db, studioId, sections);
  return toPage(row);
}

const updateSections = (db: Db, studioId: string, slug: string, sections: Section[]) =>
  db
    .update(schema.pages)
    .set({ sections: Sections.parse(sections) })
    .where(and(eq(schema.pages.studioId, studioId), eq(schema.pages.slug, slug)))
    .returning();

export async function getThemeSettings(db: Db, studioId: string): Promise<ThemeRecord | null> {
  const [row] = await db
    .select()
    .from(schema.themesSettings)
    .where(eq(schema.themesSettings.studioId, studioId));
  if (!row) return null;
  return { studioId, themeKey: ThemeKey.parse(row.themeKey), settings: ThemeSettings.parse(row.settings) };
}

export async function saveThemeSettings(
  db: Db,
  studioId: string,
  input: ThemeChoice,
): Promise<ThemeRecord> {
  await upsertTheme(db, studioId, input);
  return { studioId, ...ThemeChoice.parse(input) };
}

function upsertTheme(db: Db, studioId: string, input: ThemeChoice) {
  const { themeKey, settings } = ThemeChoice.parse(input);
  return db
    .insert(schema.themesSettings)
    .values({ studioId, themeKey, settings })
    .onConflictDoUpdate({
      target: schema.themesSettings.studioId,
      set: { themeKey, settings },
    });
}

export type FeedRecord = { url: string; feedUrl: string; items: FeedItem[]; checkedAt: number };

const deleteUnusedFeeds = (db: Db, studioId: string, sections: Section[]) =>
  db
    .delete(schema.feeds)
    .where(and(eq(schema.feeds.studioId, studioId), sql`${schema.feeds.url} NOT IN (SELECT value FROM json_each(${JSON.stringify(feedUrls(sections))}))`));

// What one save of the editor stores. D1 runs a batch as one transaction, so it is all or nothing.
// `feeds` are those of the sections, the stored ones too: another save may have deleted them since they were read.
export async function saveHome(
  db: Db,
  studioId: string,
  { sections, theme, feeds: used = [] }: { sections: Section[]; theme: ThemeChoice; feeds?: FeedRecord[] },
): Promise<void> {
  const { feeds } = schema;
  await db.batch([
    updateSections(db, studioId, "", sections),
    upsertTheme(db, studioId, theme),
    deleteUnusedFeeds(db, studioId, sections),
    ...used.map((feed) => db.insert(feeds).values({ studioId, ...feed, items: FeedItem.array().parse(feed.items) }).onConflictDoNothing()),
  ]);
}

export async function getFeeds(db: Db, studioId: string): Promise<FeedRecord[]> {
  const rows = await db.select().from(schema.feeds).where(eq(schema.feeds.studioId, studioId));
  return rows.map(({ url, feedUrl, items, checkedAt }) => ({ url, feedUrl, items: FeedItem.array().parse(items), checkedAt }));
}

// True for one caller only, however many saw the same checkedAt.
export async function claimFeedCheck(db: Db, studioId: string, { url, checkedAt }: FeedRecord): Promise<boolean> {
  const { feeds } = schema;
  const claimed = await db
    .update(feeds)
    .set({ checkedAt: Date.now() })
    .where(and(eq(feeds.studioId, studioId), eq(feeds.url, url), eq(feeds.checkedAt, checkedAt)))
    .returning({ url: feeds.url });
  return claimed.length > 0;
}

export async function updateFeed(db: Db, studioId: string, url: string, { feedUrl, items }: Pick<FeedRecord, "feedUrl" | "items">): Promise<void> {
  const { feeds } = schema;
  await db.update(feeds).set({ feedUrl, items: FeedItem.array().parse(items) }).where(and(eq(feeds.studioId, studioId), eq(feeds.url, url)));
}

export async function getTracking(db: Db, studioId: string): Promise<Tracking> {
  const [row] = await db.select({ tracking: schema.studios.tracking }).from(schema.studios).where(eq(schema.studios.id, studioId));
  return Tracking.parse(row?.tracking ?? {});
}

export async function saveTracking(db: Db, studioId: string, tracking: Tracking): Promise<void> {
  await db.update(schema.studios).set({ tracking: Tracking.parse(tracking) }).where(eq(schema.studios.id, studioId));
}

// Adds a studio with an empty home page and the default theme, unless its handle or its owner already has one.
// The unique columns decide that, and D1 runs a batch as one transaction, so of several calls at once one adds
// everything and the others nothing: their later statements find no studio with their id.
async function addStudio(d1: D1Database, { handle, ownerId, name }: { handle: string; ownerId: string | null; name: string }): Promise<void> {
  const id = crypto.randomUUID();
  const added = "WHERE EXISTS (SELECT 1 FROM studios WHERE id = ?)";
  await d1.batch([
    d1.prepare("INSERT INTO studios (id, handle, owner_id, name) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(id, handle, ownerId, name),
    d1
      .prepare(`INSERT INTO pages (id, studio_id, slug, title, sections, published_at) SELECT ?, ?, '', ?, '[]', ? ${added}`)
      .bind(crypto.randomUUID(), id, name, Date.now(), id),
    d1
      .prepare(`INSERT INTO themes_settings (studio_id, theme_key, settings) SELECT ?, ?, ? ${added}`)
      .bind(id, DEFAULT_THEME.themeKey, JSON.stringify(DEFAULT_THEME.settings), id),
  ]);
}

// The id of the one studio the members share. The first operator to open /admin creates it.
export async function ensureStudio(d1: D1Database, name: string): Promise<string> {
  const find = () => d1.prepare("SELECT id FROM studios WHERE owner_id IS NULL LIMIT 1").first<{ id: string }>();
  const existing = await find();
  if (existing) return existing.id;
  await addStudio(d1, { handle: SHARED_HANDLE, ownerId: null, name });
  return (await find())!.id;
}

export async function getOwnStudio(d1: D1Database, ownerId: string): Promise<{ studioId: string; address: Handle } | null> {
  const row = await d1.prepare("SELECT id, handle FROM studios WHERE owner_id = ?").bind(ownerId).first<{ id: string; handle: string }>();
  return row && { studioId: row.id, address: Handle.parse(row.handle) };
}

// False when someone else has the name. An owner who has a studio keeps it, whatever its name.
export async function createOwnStudio(d1: D1Database, ownerId: string, handle: Handle): Promise<boolean> {
  // Named after the page, not the person: the name is the public title until the first save.
  await addStudio(d1, { handle, ownerId, name: handle });
  return (await getOwnStudio(d1, ownerId)) !== null;
}

// Finds the studio in the same statement, so that a hit costs one query, and none is stored for a page that does not exist.
export async function recordHit(db: Db, address: PageAddress, hit: Hit): Promise<void> {
  const { kind, target, source, device } = { target: "", source: "", device: "", ...hit } as const;
  await db.run(sql`
    INSERT INTO page_stats (studio_id, hour, kind, target, source, device, count)
    SELECT id, ${epochHour(Date.now())}, ${kind}, ${target}, ${source}, ${device}, 1 FROM studios WHERE ${isAt(address)} LIMIT 1
    ON CONFLICT (studio_id, hour, kind, target, source, device) DO UPDATE SET count = count + 1`);
}

// The counts of the period by local day, oldest first, and the days themselves, which include those with no count.
export async function getDailyCounts(db: Db, studioId: string, period: Period): Promise<{ days: LocalDay[]; rows: DailyCount[] }> {
  const { pageStats, studios } = schema;
  const [[studio], [oldest]] = await db.batch([
    db.select({ timeZone: studios.timezone }).from(studios).where(eq(studios.id, studioId)),
    db.select({ hour: min(pageStats.hour) }).from(pageStats).where(eq(pageStats.studioId, studioId)),
  ]);
  const days = localDays(period, { now: Date.now(), timeZone: studio!.timeZone, oldestHour: oldest!.hour });
  // Added up in the database, so that a year of hourly counters does not travel to the Worker.
  // CROSS JOIN keeps the days on the outside: each one then reads only its own hours.
  const rows = await db.all<DailyCount>(sql`
    SELECT day.value ->> 'date' AS date, kind, target, source, device, SUM(count) AS count
    FROM json_each(${JSON.stringify(days)}) AS day
    CROSS JOIN page_stats ON studio_id = ${studioId} AND hour >= day.value ->> 'start' AND hour < day.value ->> 'end'
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 1, 2 DESC, 6 DESC`);
  return { days, rows };
}
