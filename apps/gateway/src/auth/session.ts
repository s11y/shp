import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { members } from "../db/schema.ts";
import { isMemberRole, type MemberRole } from "../domain/member.ts";
import type { Auth } from "./auth.ts";

export type Operator = { id: string; email: string; name: string; role: MemberRole };

// No session -> null. A session whose user has no members row is signed in but has no role.
export async function getSession(auth: Auth, db: D1Database, headers: Headers) {
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  const row = await drizzle(db).select({ role: members.role }).from(members).where(eq(members.userId, session.user.id)).get();
  const { id, email, name } = session.user;
  return { id, email, name, role: row && isMemberRole(row.role) ? row.role : null };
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
