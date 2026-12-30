import { randomSlug, type Slug } from "./link";

export type Viewer = { id: string; name: string; isAdmin: boolean };

/** Creates the owner on their first visit and follows a name change made in the gateway. */
export const ensureOwner = (db: D1Database, id: string, name: string) =>
  db.prepare("INSERT INTO owners (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name WHERE name <> excluded.name").bind(id, name).run();

// --- Links --------------------------------------------------------------------------------------

export type Link = { slug: string; url: string; title: string; ownerName: string; clicks: number };

// Who reaches a link: its owner, and every admin. ?1 and ?2 are bound by `reach`.
const REACHABLE = "(?1 OR owner_id = ?2)";
const reach = (viewer: Viewer) => [viewer.isAdmin ? 1 : 0, viewer.id] as const;

const LINK = `SELECT l.slug, l.url, l.title, o.name AS ownerName, (SELECT COALESCE(SUM(count), 0) FROM clicks c WHERE c.slug = l.slug) AS clicks
  FROM links l JOIN owners o ON o.id = l.owner_id WHERE ${REACHABLE}`;

const PAGE_SIZE = 20;

/** One page of the links, newest first. A page past the end is the last one, as after deleting its only link. */
export async function listLinks(db: D1Database, viewer: Viewer, wanted: number): Promise<{ links: Link[]; page: number; pages: number }> {
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM links WHERE ${REACHABLE}`).bind(...reach(viewer)).first<number>("n");
  const pages = Math.max(1, Math.ceil(total! / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  const { results } = await db.prepare(`${LINK} ORDER BY l.created_at DESC, l.slug LIMIT ?3 OFFSET ?4`).bind(...reach(viewer), PAGE_SIZE, (page - 1) * PAGE_SIZE).all<Link>();
  return { links: results, page, pages };
}

export const linkFor = (db: D1Database, viewer: Viewer, slug: string) =>
  db.prepare(`${LINK} AND l.slug = ?3`).bind(...reach(viewer), slug).first<Link>();

type LinkInput = Pick<Link, "url" | "title">;

async function insert(db: D1Database, ownerId: string, { url, title }: LinkInput, slug: Slug) {
  const sql = "INSERT INTO links (slug, owner_id, url, title, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING";
  return (await db.prepare(sql).bind(slug, ownerId, url, title, Date.now()).run()).meta.changes > 0;
}

/** Makes a link and returns its slug, or null when the chosen one is taken. Without a choice, a free one is found. */
export async function createLink(db: D1Database, ownerId: string, link: LinkInput, slug: Slug | null): Promise<Slug | null> {
  if (slug) return (await insert(db, ownerId, link, slug)) ? slug : null;
  for (let tries = 0; tries < 5; tries++) {
    const random = randomSlug();
    if (await insert(db, ownerId, link, random)) return random;
  }
  throw new Error("No free slug found");
}

export const updateLink = (db: D1Database, viewer: Viewer, slug: string, { url, title }: LinkInput) =>
  db.prepare(`UPDATE links SET url = ?4, title = ?5 WHERE slug = ?3 AND ${REACHABLE}`).bind(...reach(viewer), slug, url, title).run();

/** Its clicks go with it. */
export const deleteLink = (db: D1Database, viewer: Viewer, slug: string) =>
  db.prepare(`DELETE FROM links WHERE slug = ?3 AND ${REACHABLE}`).bind(...reach(viewer), slug).run();

export const destinationOf = (db: D1Database, slug: Slug) => db.prepare("SELECT url FROM links WHERE slug = ?").bind(slug).first<string>("url");

// --- Clicks -------------------------------------------------------------------------------------

const HOUR = 3_600_000;
// Days are Japan's, which is a whole number of hours from UTC.
const JST = 9;

export const countClick = (db: D1Database, slug: Slug, now: number) =>
  db
    .prepare("INSERT INTO clicks (slug, hour, count) VALUES (?, ?, 1) ON CONFLICT (slug, hour) DO UPDATE SET count = count + 1")
    .bind(slug, Math.floor(now / HOUR))
    .run();

/** The last 30 days, oldest first, including the days nobody clicked. */
export async function dailyClicks(db: D1Database, slug: string, now: number) {
  const today = Math.floor((now / HOUR + JST) / 24);
  const { results } = await db
    .prepare(`SELECT (hour + ${JST}) / 24 AS day, SUM(count) AS count FROM clicks WHERE slug = ? AND hour >= ? GROUP BY day`)
    .bind(slug, (today - 29) * 24 - JST)
    .all<{ day: number; count: number }>();
  const counts = new Map(results.map((row) => [row.day, row.count]));
  return Array.from({ length: 30 }, (_, i) => today - 29 + i).map((day) => ({
    date: new Date(day * 24 * HOUR).toISOString().slice(0, 10),
    count: counts.get(day) ?? 0,
  }));
}
