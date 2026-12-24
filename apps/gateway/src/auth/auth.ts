import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { handoffSession } from "./handoff.ts";
import * as schema from "../db/schema.ts";
import type { GatewayEnv } from "../env.ts";

export const AUTH_BASE_PATH = "/_gateway/api/auth";
export const COOKIE_PREFIX = "shp";

// Built per request. `origin` must come from a host that is registered in app_hosts (the caller
// checks); cookies are host-only, so an operator signs in once per app host, or arrives with a
// handoff token from the gateway dashboard (auth/handoff.ts).
export function createAuth(env: Pick<GatewayEnv, "DB" | "BETTER_AUTH_SECRET">, origin: string) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: [origin],
    database: drizzleAdapter(drizzle(env.DB), {
      provider: "sqlite",
      schema: { users: schema.users, session: schema.session, account: schema.account, verification: schema.verification },
    }),
    user: { modelName: "users" },
    // The first owner is created by /_gateway/setup. Public sign-up must stay closed.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8 },
    advanced: { cookiePrefix: COOKIE_PREFIX },
    plugins: [handoffSession],
  });
}

export type Auth = ReturnType<typeof createAuth>;
