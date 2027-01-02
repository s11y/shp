import { MANAGES, type AppRole, type MemberRole, type Membership } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";
import { createAuth } from "./auth.ts";
import { APPS_JSON, type Operator } from "./session.ts";

type MembersEnv = Pick<GatewayEnv, "DB" | "BETTER_AUTH_SECRET">;

/** What the members screen can set. Every app it grants is in the shared space. */
export type MemberInput = { name: string; email: string; role: MemberRole; apps: Record<string, AppRole> };
export type Member = Membership & { id: string; name: string; email: string };
/** Who is making the change. Each statement below checks the target's current role against theirs. */
export type Actor = { id: string; role: MemberRole };
export const actorOf = (o: Operator): Actor => ({ id: o.id, role: o.membership.role });

export type MemberResult = { ok: true } | { ok: false; reason: "duplicateEmail" | "lastOwner" | "notFound" | "self" | "forbidden" | "ownSpace" | "appFailed" };

// No 0/O, 1/l/I: the owner reads this out or types it from a screen.
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const PASSWORD_LENGTH = 16;

export function generatePassword(): string {
  const limit = 256 - (256 % PASSWORD_ALPHABET.length);
  let out = "";
  while (out.length < PASSWORD_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(PASSWORD_LENGTH))) {
      if (byte < limit && out.length < PASSWORD_LENGTH) out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
    }
  }
  return out;
}

// Better Auth looks users up by lower-cased email, so store it that way.
const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function isDuplicateEmail(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: users\.email/.test(`${error.message} ${String(error.cause)}`);
}

/** The SQL of hasOwnSpace (domain/member.ts). `userId` is an SQL expression. */
const ownSpace = (userId: string) => `EXISTS (SELECT 1 FROM member_apps s WHERE s.user_id = ${userId} AND s.space = 'own')`;

type MemberRow = Omit<Member, "apps"> & { apps: string };
const SELECT_MEMBERS = `SELECT u.id, u.name, u.email, m.role, ${APPS_JSON} AS apps FROM members m JOIN users u ON u.id = m.user_id`;
const toMembers = ({ results }: D1Result<MemberRow>): Member[] => results.map((row) => ({ ...row, apps: JSON.parse(row.apps) }));

/** The people the members screen adds and edits. */
export async function listMembers(db: D1Database): Promise<Member[]> {
  return toMembers(await db.prepare(`${SELECT_MEMBERS} WHERE NOT ${ownSpace("m.user_id")} ORDER BY m.created_at, u.name`).all<MemberRow>());
}

export const OWN_SPACE_PAGE_SIZE = 50;
export type OwnSpaceMembers = { members: Member[]; total: number; page: number; pages: number };

/** One page of the people with a space of their own, newest first. A page past the end is the last one. */
export async function listOwnSpaceMembers(db: D1Database, wanted: number): Promise<OwnSpaceMembers> {
  const total = (await db.prepare(`SELECT count(*) AS n FROM members m WHERE ${ownSpace("m.user_id")}`).first<{ n: number }>())!.n;
  const pages = Math.max(1, Math.ceil(total / OWN_SPACE_PAGE_SIZE));
  const page = Math.min(Math.max(1, wanted), pages);
  const rows = db
    .prepare(`${SELECT_MEMBERS} WHERE ${ownSpace("m.user_id")} ORDER BY m.created_at DESC, u.id LIMIT ? OFFSET ?`)
    .bind(OWN_SPACE_PAGE_SIZE, (page - 1) * OWN_SPACE_PAGE_SIZE);
  return { members: total === 0 ? [] : toMembers(await rows.all<MemberRow>()), total, page, pages };
}

// A member row may stop being an owner only while another owner remains. The check is part of
// the statement that changes the row, so two concurrent demotions cannot both succeed.
const OTHER_OWNER_EXISTS = `EXISTS (
  SELECT 1 FROM members o WHERE o.role = 'owner' AND o.user_id <> m.user_id
)`;

const manageable = (actor: Actor) => JSON.stringify(MANAGES[actor.role]);

// Why a statement changed nothing.
async function blocked(db: D1Database, actor: Actor, userId: string): Promise<MemberResult> {
  const row = await db.prepare(`SELECT m.role, ${ownSpace("m.user_id")} AS own FROM members m WHERE m.user_id = ?`).bind(userId).first<{ role: MemberRole; own: number }>();
  if (!row) return { ok: false, reason: "notFound" };
  if (!MANAGES[actor.role].includes(row.role)) return { ok: false, reason: "forbidden" };
  return { ok: false, reason: row.own ? "ownSpace" : "lastOwner" };
}

// Apps that are not installed are left out.
const grantApps = (db: D1Database, userId: string, role: MemberRole, apps: Record<string, AppRole>) =>
  db
    .prepare(
      `INSERT INTO member_apps (user_id, app_id, role) SELECT ?1, a.id, g.value FROM json_each(?2) g JOIN apps a ON a.id = g.key
       WHERE EXISTS (SELECT 1 FROM members WHERE user_id = ?1 AND role = ?3) AND NOT ${ownSpace("?1")}`,
    )
    .bind(userId, JSON.stringify(apps), role);

// Creates the user, its password login and its membership in one batch. The password is returned
// to the caller to show once; only its hash is stored.
export async function issueMember(env: MembersEnv, origin: string, input: MemberInput): Promise<MemberResult & { password?: string }> {
  const password = generatePassword();
  const hash = await (await createAuth(env, origin).$context).password.hash(password);
  const userId = crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, name, email, email_verified) VALUES (?, ?, ?, 1)").bind(userId, input.name, normalizeEmail(input.email)),
      env.DB
        .prepare("INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES (?, ?, 'credential', ?, ?)")
        .bind(crypto.randomUUID(), userId, userId, hash),
      env.DB.prepare("INSERT INTO members (user_id, role) VALUES (?, ?)").bind(userId, input.role),
      grantApps(env.DB, userId, input.role, input.apps),
    ]);
  } catch (error) {
    if (isDuplicateEmail(error)) return { ok: false, reason: "duplicateEmail" };
    throw error;
  }
  return { ok: true, password };
}

// The first statement does nothing when the actor may not change this person. The role then stays one that
// differs from `input.role`, which the actor may assign, so the statements after it do nothing either.
// Someone with a space of their own can have that same role, so each statement leaves them alone by itself.
export async function updateMember(db: D1Database, actor: Actor, userId: string, input: MemberInput): Promise<MemberResult> {
  try {
    const [role, user] = await db.batch([
      db
        .prepare(
          `UPDATE members AS m SET role = ?1 WHERE m.user_id = ?2
           AND m.role IN (SELECT value FROM json_each(?3)) AND NOT ${ownSpace("m.user_id")}
           AND (m.role <> 'owner' OR ?1 = 'owner' OR ${OTHER_OWNER_EXISTS})`,
        )
        .bind(input.role, userId, manageable(actor)),
      db
        .prepare(
          `UPDATE users SET name = ?, email = ? WHERE id = ?
           AND EXISTS (SELECT 1 FROM members WHERE user_id = users.id AND role = ?) AND NOT ${ownSpace("users.id")}`,
        )
        .bind(input.name, normalizeEmail(input.email), userId, input.role),
      db
        .prepare(`DELETE FROM member_apps WHERE user_id = ?1 AND EXISTS (SELECT 1 FROM members WHERE user_id = ?1 AND role = ?2) AND NOT ${ownSpace("?1")}`)
        .bind(userId, input.role),
      grantApps(db, userId, input.role, input.apps),
    ]);
    if (role!.meta.changes === 0) return blocked(db, actor, userId);
    return user!.meta.changes === 0 ? { ok: false, reason: "notFound" } : { ok: true };
  } catch (error) {
    if (isDuplicateEmail(error)) return { ok: false, reason: "duplicateEmail" };
    throw error;
  }
}

// Replaces the password and ends every session of that user, so the old login stops working.
export async function resetPassword(
  env: MembersEnv,
  origin: string,
  actor: Actor,
  userId: string,
): Promise<MemberResult & { password?: string }> {
  if (userId === actor.id) return { ok: false, reason: "self" };
  const password = generatePassword();
  const hash = await (await createAuth(env, origin).$context).password.hash(password);
  const allowed = `EXISTS (SELECT 1 FROM members m WHERE m.user_id = ?1 AND m.role IN (SELECT value FROM json_each(?2))) AND NOT ${ownSpace("?1")}`;
  const [account] = await env.DB.batch([
    env.DB.prepare(`UPDATE account SET password = ?3 WHERE user_id = ?1 AND provider_id = 'credential' AND ${allowed}`).bind(userId, manageable(actor), hash),
    env.DB.prepare(`DELETE FROM session WHERE user_id = ?1 AND ${allowed}`).bind(userId, manageable(actor)),
  ]);
  return account!.meta.changes === 0 ? blocked(env.DB, actor, userId) : { ok: true, password };
}

// Foreign keys cascade from users to account, session and members. Callers go through removeMember (erase.ts).
export async function deleteMember(db: D1Database, actor: Actor, userId: string): Promise<MemberResult> {
  if (userId === actor.id) return { ok: false, reason: "self" };
  const result = await db
    .prepare(
      `DELETE FROM users WHERE id = ?1 AND EXISTS (
         SELECT 1 FROM members m WHERE m.user_id = users.id
         AND m.role IN (SELECT value FROM json_each(?2))
         AND (m.role <> 'owner' OR ${OTHER_OWNER_EXISTS})
       )`,
    )
    .bind(userId, manageable(actor))
    .run();
  return result.meta.changes === 0 ? blocked(db, actor, userId) : { ok: true };
}

/** Someone with a space of their own deletes themselves. They hold no role that somebody else depends on. */
export async function deleteOwnSpaceMember(db: D1Database, userId: string): Promise<MemberResult> {
  const { meta } = await db.prepare(`DELETE FROM users WHERE id = ? AND ${ownSpace("users.id")}`).bind(userId).run();
  return meta.changes === 0 ? { ok: false, reason: "notFound" } : { ok: true };
}

export async function updateOwnProfile(db: D1Database, userId: string, input: { name: string; email: string }): Promise<MemberResult> {
  try {
    await db.prepare("UPDATE users SET name = ?, email = ? WHERE id = ?").bind(input.name, normalizeEmail(input.email), userId).run();
    return { ok: true };
  } catch (error) {
    if (isDuplicateEmail(error)) return { ok: false, reason: "duplicateEmail" };
    throw error;
  }
}
