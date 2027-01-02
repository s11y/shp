import { SPACES } from "@shp/app-sdk";
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const apps = sqliteTable("apps", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  workerName: text("worker_name").notNull(),
  manifest: text("manifest").notNull(),
  version: text("version").notNull(),
  installedAt: integer("installed_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
});

export const appHosts = sqliteTable("app_hosts", {
  hostname: text("hostname").primaryKey(),
  appId: text("app_id")
    .notNull()
    .references(() => apps.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["subdomain", "custom"] }).notNull(),
  /** Serves the app's public pages only: no admin, no sign-in. */
  publicOnly: integer("public_only", { mode: "boolean" }).notNull().default(false),
});

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`)
    .$onUpdate(() => new Date()),
};

// users + session + account + verification follow Better Auth's core schema
// (`user.modelName: "users"` in src/auth/auth.ts).
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  ...timestamps,
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const members = sqliteTable("members", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "admin", "member"] }).notNull(),
  createdAt: timestamps.createdAt,
});

/** The apps a person whose role is "member" may open, and their role inside each. */
export const memberApps = sqliteTable(
  "member_apps",
  {
    userId: text("user_id")
      .notNull()
      .references(() => members.userId, { onDelete: "cascade" }),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["member", "admin"] }).notNull(),
    /** "own" keeps the person to their own data in the app. The members screen grants only "shared". */
    space: text("space", { enum: SPACES }).notNull().default("shared"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.appId] })],
);

/** Which version of the terms a person agreed to when they signed up. */
export const agreements = sqliteTable(
  "agreements",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    agreedAt: integer("agreed_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.version] })],
);

// One-time tokens that move an operator between the gateway host and an app host (see auth/handoff.ts).
// Only the SHA-256 of the token is stored.
export const handoffTokens = sqliteTable(
  "handoff_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull(),
    /** Unix seconds. */
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("handoff_tokens_expires_at_idx").on(t.expiresAt)],
);

// The shp CLI writes the two tables below (packages/cli/src/state.ts). The gateway Worker reads only the setting `signup` (auth/signup.ts).
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  /** JSON. */
  value: text("value").notNull(),
});

/** Existing resources an app binds instead of `shp-<id>--<binding>`. No FK: recorded before the app's `apps` row exists. */
export const adoptions = sqliteTable(
  "adoptions",
  {
    appId: text("app_id").notNull(),
    kind: text("kind", { enum: ["d1", "r2", "kv"] }).notNull(),
    binding: text("binding").notNull(),
    resourceName: text("resource_name").notNull(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.kind, t.binding] })],
);
