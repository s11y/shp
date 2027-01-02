import { parseManifest } from "@shp/app-sdk";
import { z } from "zod";
import { appAccess } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";

const HttpsUrl = z.url({ protocol: /^https$/ });

/** The setting `signup`, which `shp signup enable` writes. */
const SignupSetting = z.object({ appId: z.string(), termsUrl: HttpsUrl, privacyUrl: HttpsUrl, termsVersion: z.string().min(1) });

/** Where people who sign up get a space of their own, and what they agree to. */
export type Signup = z.infer<typeof SignupSetting> & { appName: string };

/** Null while nobody new may sign up: it was never enabled, the app cannot take them, or there is no owner yet. */
export async function openSignup(db: D1Database): Promise<Signup | null> {
  const row = await db
    .prepare(
      `SELECT s.value, a.manifest FROM settings s JOIN apps a ON a.id = json_extract(s.value, '$.appId')
       WHERE s.key = 'signup' AND EXISTS (SELECT 1 FROM members WHERE role = 'owner')`,
    )
    .first<{ value: string; manifest: string }>();
  if (!row) return null;
  const setting = SignupSetting.parse(JSON.parse(row.value));
  const app = parseManifest(JSON.parse(row.manifest));
  const takesThem = app.admin !== undefined && appAccess(app, { role: "member", apps: { [app.id]: { role: "member", space: "own" } } }) !== null;
  return takesThem ? { ...setting, appName: app.name } : null;
}

/** Null when the gateway has no OAuth client, or no host of its own to come back to. */
export const googleClient = (env: GatewayEnv): { clientId: string; clientSecret: string } | null =>
  env.GATEWAY_HOST && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : null;

/** Came from Google and did not agree. `users` is the row in question. */
const PENDING = `EXISTS (SELECT 1 FROM account WHERE user_id = users.id AND provider_id = 'google') AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = users.id)`;

/** How long such a person is kept. */
export const PENDING_HOURS = 24;

/**
 * Records the agreement and gives the person their space, together or not at all. Sending it twice changes nothing more.
 * Someone who already is a member gets no agreement, and the statements after the first need one.
 */
export async function completeSignup(db: D1Database, userId: string, { appId, termsVersion }: Signup): Promise<void> {
  const agreed = "EXISTS (SELECT 1 FROM agreements WHERE user_id = ?1 AND version = ?2)";
  await db.batch([
    db
      .prepare(
        `INSERT INTO agreements (user_id, version) SELECT ?1, ?2
         WHERE EXISTS (SELECT 1 FROM account WHERE user_id = ?1 AND provider_id = 'google')
         AND EXISTS (SELECT 1 FROM apps WHERE id = ?3) AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = ?1)`,
      )
      .bind(userId, termsVersion, appId),
    db.prepare(`INSERT INTO members (user_id, role) SELECT ?1, 'member' WHERE ${agreed} ON CONFLICT DO NOTHING`).bind(userId, termsVersion),
    db
      .prepare(`INSERT INTO member_apps (user_id, app_id, role, space) SELECT ?1, id, 'member', 'own' FROM apps WHERE id = ?3 AND ${agreed} ON CONFLICT DO NOTHING`)
      .bind(userId, termsVersion, appId),
    db.prepare(`DELETE FROM users WHERE created_at < ? AND ${PENDING}`).bind(Date.now() - PENDING_HOURS * 60 * 60 * 1000),
  ]);
}

/** Forgets the person if they did not agree yet. Anyone else stays. */
export async function cancelSignup(db: D1Database, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM users WHERE id = ? AND ${PENDING}`).bind(userId).run();
}
