import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Tokyo"),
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
