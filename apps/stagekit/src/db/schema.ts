import { sql } from "drizzle-orm";
import { integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { DEVICES, SOURCES } from "../domain/visit";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`)
    .$onUpdate(() => new Date()),
};

export const studios = sqliteTable("studios", {
  id: text("id").primaryKey(),
  handle: text("handle").notNull().unique(),
  // The one person the studio belongs to, by the gateway's user id. Its page is at `/<handle>`.
  // Null for the studio the members share, whose page is at `/`.
  ownerId: text("owner_id").unique(),
  // That person's address, to write to them about their page. The gateway never changes the address of someone with a
  // space of their own, so the one they came with stays right.
  ownerEmail: text("owner_email"),
  // Since when its page is stopped. Only a studio with an owner is ever stopped.
  suspendedAt: integer("suspended_at", { mode: "timestamp_ms" }),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Tokyo"),
  // JSON of Tracking. Read and written only through src/db/repo.ts, which validates it.
  tracking: text("tracking", { mode: "json" }).notNull().default(sql`'{}'`),
  ...timestamps,
});

export const pages = sqliteTable(
  "pages",
  {
    id: text("id").primaryKey(),
    studioId: text("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    // The top page has the empty string as its slug.
    slug: text("slug").notNull().default(""),
    title: text("title").notNull(),
    // JSON array of Section. Read and written only through src/db/repo.ts, which validates it.
    sections: text("sections", { mode: "json" }).notNull().default(sql`'[]'`),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("pages_studio_slug_idx").on(t.studioId, t.slug)],
);

export const themesSettings = sqliteTable("themes_settings", {
  studioId: text("studio_id")
    .primaryKey()
    .references(() => studios.id, { onDelete: "cascade" }),
  themeKey: text("theme_key").notNull(),
  // JSON of ThemeSettings. Validated by src/db/repo.ts.
  settings: text("settings", { mode: "json" }).notNull(),
  ...timestamps,
});

// The latest articles of each feed on a studio's page, by the URL the owner typed. Kept apart from the sections, so
// that a refresh and a save of the editor never overwrite each other.
export const feeds = sqliteTable(
  "feeds",
  {
    studioId: text("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    // Where the feed itself is: the URL, or what its page names.
    feedUrl: text("feed_url").notNull(),
    // JSON array of FeedItem. Read and written only through src/db/repo.ts, which validates it.
    items: text("items", { mode: "json" }).notNull(),
    // When a refresh last started, whether or not it worked.
    checkedAt: integer("checked_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.studioId, t.url] })],
);

// Page views and link clicks, counted per UTC hour. Nothing about the visitor is stored.
export const pageStats = sqliteTable(
  "page_stats",
  {
    studioId: text("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    // Unix epoch hours.
    hour: integer("hour").notNull(),
    kind: text("kind", { enum: ["view", "click"] }).notNull(),
    // "" for a view; a ClickTarget (src/domain/stats.ts) for a click.
    target: text("target").notNull().default(""),
    // "" for a click, and for a view counted before these two columns existed.
    source: text("source", { enum: ["", ...SOURCES] }).notNull().default(""),
    device: text("device", { enum: ["", ...DEVICES] }).notNull().default(""),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.studioId, t.hour, t.kind, t.target, t.source, t.device] })],
);
