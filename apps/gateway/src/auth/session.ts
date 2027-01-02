import type { Membership } from "../domain/member.ts";
import type { Auth } from "./auth.ts";

export type Operator = { id: string; email: string; name: string; membership: Membership };

/** A person's `apps` as a JSON object, for a query whose members row is `m`. */
export const APPS_JSON = "(SELECT json_group_object(app_id, json_object('role', role, 'space', space)) FROM member_apps WHERE user_id = m.user_id)";

export async function loadMembership(db: D1Database, userId: string): Promise<Membership | null> {
  const row = await db.prepare(`SELECT m.role, ${APPS_JSON} AS apps FROM members m WHERE m.user_id = ?`).bind(userId).first<{ role: Membership["role"]; apps: string }>();
  return row && { role: row.role, apps: JSON.parse(row.apps) };
}

// No session -> null. A session whose user has no members row is signed in but has no membership.
export async function getSession(auth: Auth, db: D1Database, headers: Headers) {
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  const { id, email, name } = session.user;
  return { id, email, name, membership: await loadMembership(db, id) };
}

/** Accepts only same-host relative paths ("/x?y"). Anything else becomes "/". */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  if (next === "/_gateway" || next.startsWith("/_gateway/")) return "/";
  try {
    if (new URL(next, "http://x.invalid").origin !== "http://x.invalid") return "/";
  } catch {
    return "/";
  }
  return next;
}
