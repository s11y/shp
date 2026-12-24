import type { GatewayEnv } from "../env.ts";
import { createAuth } from "./auth.ts";

// Compares SHA-256 digests with a constant-time check, so neither length nor content leaks.
// An unset or empty SETUP_TOKEN refuses everything.
export async function isSetupTokenValid(expected: string | undefined, given: string | null): Promise<boolean> {
  if (!expected || !given) return false;
  const digest = async (value: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const [a, b] = await Promise.all([digest(expected), digest(given)]);
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)];
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

export async function hasOwner(db: D1Database): Promise<boolean> {
  return (await db.prepare("SELECT 1 AS n FROM members LIMIT 1").first()) !== null;
}

export type SetupInput = { email: string; password: string; name: string };

// Creates the first owner. All statements run in one D1 batch (one transaction). The user insert
// only inserts while members is empty; the others only insert while THIS call's user row exists.
// D1 runs batches one at a time, so of two concurrent submissions exactly one inserts anything;
// the other changes 0 rows. Returns false in that case.
export async function createFirstOwner(
  env: Pick<GatewayEnv, "DB" | "BETTER_AUTH_SECRET">,
  origin: string,
  input: SetupInput,
): Promise<boolean> {
  const passwordHash = await (await createAuth(env, origin).$context).password.hash(input.password);
  const userId = crypto.randomUUID();
  const db = env.DB;
  const own = "WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)";
  const results = await db.batch([
    db
      .prepare("INSERT INTO users (id, name, email, email_verified) SELECT ?, ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM members)")
      .bind(userId, input.name, input.email.trim().toLowerCase()),
    db
      .prepare(`INSERT INTO account (id, account_id, provider_id, user_id, password) SELECT ?, ?, 'credential', ?, ? ${own}`)
      .bind(crypto.randomUUID(), userId, userId, passwordHash, userId),
    db.prepare(`INSERT INTO members (user_id, role) SELECT ?, 'owner' ${own}`).bind(userId, userId),
  ]);
  return results[0]!.meta.changes === 1;
}
