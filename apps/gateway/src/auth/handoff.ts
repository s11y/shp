import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import { z } from "zod";

export const HANDOFF_TTL_SECONDS = 60;

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Stores a one-time token for `userId` to open `hostname` and returns the raw token. `appId` is the app at either end: the one being opened, or the one being left for the gateway. */
export async function issueHandoff(db: D1Database, input: { userId: string; appId: string; hostname: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const token = randomToken();
  await db.batch([
    db.prepare("DELETE FROM handoff_tokens WHERE expires_at < ?").bind(now),
    db
      .prepare("INSERT INTO handoff_tokens (token_hash, user_id, app_id, hostname, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(await sha256(token), input.userId, input.appId, input.hostname, now + HANDOFF_TTL_SECONDS),
  ]);
  return token;
}

/** Single use and host-bound: the row is deleted by the same statement that reads it. */
export async function consumeHandoff(db: D1Database, token: string, hostname: string): Promise<{ userId: string; appId: string } | null> {
  const row = await db
    .prepare("DELETE FROM handoff_tokens WHERE token_hash = ? AND hostname = ? AND expires_at >= ? RETURNING user_id, app_id")
    .bind(await sha256(token), hostname, Math.floor(Date.now() / 1000))
    .first<{ user_id: string; app_id: string }>();
  return row ? { userId: row.user_id, appId: row.app_id } : null;
}

// Server-only Better Auth endpoint: creates a session for a user the caller has already
// authenticated (by a consumed handoff token) and sets the session cookie exactly as a login does.
// SERVER_ONLY keeps it off the HTTP surface under /_gateway/api/auth.
export const handoffSession = {
  id: "handoff-session",
  endpoints: {
    createHandoffSession: createAuthEndpoint(
      "/handoff-session",
      { method: "POST", body: z.object({ userId: z.string() }), metadata: { SERVER_ONLY: true } },
      async (ctx) => {
        const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
        if (!user) return ctx.json({ ok: false as const });
        const session = await ctx.context.internalAdapter.createSession(user.id);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true as const });
      },
    ),
  },
} satisfies BetterAuthPlugin;
