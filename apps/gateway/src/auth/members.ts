import type { MemberRole } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";
import { createAuth } from "./auth.ts";

type MembersEnv = Pick<GatewayEnv, "DB" | "BETTER_AUTH_SECRET">;

export type Member = { id: string; name: string; email: string; role: MemberRole };
export type MemberInput = { name: string; email: string; role: MemberRole };

export type MemberResult = { ok: true } | { ok: false; reason: "duplicateEmail" | "lastOwner" | "notFound" | "self" };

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

export async function listMembers(db: D1Database): Promise<Member[]> {
  const { results } = await db
    .prepare("SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id ORDER BY m.created_at, u.name")
    .all<Member>();
  return results;
}

// A member row may stop being an owner only while another owner remains. The check is part of
// the statement that changes the row, so two concurrent demotions cannot both succeed.
const OTHER_OWNER_EXISTS = `EXISTS (
  SELECT 1 FROM members o WHERE o.role = 'owner' AND o.user_id <> m.user_id
)`;

async function memberExists(db: D1Database, userId: string) {
  return (await db.prepare("SELECT 1 AS n FROM members WHERE user_id = ?").bind(userId).first()) !== null;
}

async function blocked(db: D1Database, userId: string): Promise<MemberResult> {
  return { ok: false, reason: (await memberExists(db, userId)) ? "lastOwner" : "notFound" };
}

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
    ]);
  } catch (error) {
    if (isDuplicateEmail(error)) return { ok: false, reason: "duplicateEmail" };
    throw error;
  }
  return { ok: true, password };
}

export async function updateMember(db: D1Database, userId: string, input: MemberInput): Promise<MemberResult> {
  try {
    const [role, user] = await db.batch([
      db
        .prepare(
          `UPDATE members AS m SET role = ?1 WHERE m.user_id = ?2
           AND (m.role <> 'owner' OR ?1 = 'owner' OR ${OTHER_OWNER_EXISTS})`,
        )
        .bind(input.role, userId),
      db
        .prepare(
          `UPDATE users SET name = ?, email = ? WHERE id = ?
           AND EXISTS (SELECT 1 FROM members WHERE user_id = users.id AND role = ?)`,
        )
        .bind(input.name, normalizeEmail(input.email), userId, input.role),
    ]);
    if (role!.meta.changes === 0) return blocked(db, userId);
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
  actorId: string,
  userId: string,
): Promise<MemberResult & { password?: string }> {
  if (userId === actorId) return { ok: false, reason: "self" };
  const password = generatePassword();
  const hash = await (await createAuth(env, origin).$context).password.hash(password);
  const isMember = "EXISTS (SELECT 1 FROM members WHERE user_id = ?)";
  const [account] = await env.DB.batch([
    env.DB.prepare(`UPDATE account SET password = ? WHERE user_id = ? AND provider_id = 'credential' AND ${isMember}`).bind(hash, userId, userId),
    env.DB.prepare(`DELETE FROM session WHERE user_id = ? AND ${isMember}`).bind(userId, userId),
  ]);
  return account!.meta.changes === 0 ? { ok: false, reason: "notFound" } : { ok: true, password };
}

// Foreign keys cascade from users to account, session and members.
export async function deleteMember(db: D1Database, actorId: string, userId: string): Promise<MemberResult> {
  if (userId === actorId) return { ok: false, reason: "self" };
  const result = await db
    .prepare(
      `DELETE FROM users WHERE id = ?1 AND EXISTS (
         SELECT 1 FROM members m WHERE m.user_id = users.id
         AND (m.role <> 'owner' OR ${OTHER_OWNER_EXISTS})
       )`,
    )
    .bind(userId)
    .run();
  return result.meta.changes === 0 ? blocked(db, userId) : { ok: true };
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
