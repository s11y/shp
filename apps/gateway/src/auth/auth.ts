import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { handoffSession } from "./handoff.ts";
import * as schema from "../db/schema.ts";
import { NAME_MAX } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";

export const AUTH_BASE_PATH = "/_gateway/api/auth";
export const COOKIE_PREFIX = "shp";

/** `signUp` lets in people who were never here. Without it, only those who signed up before. */
export type GoogleSignIn = { clientId: string; clientSecret: string; signUp: boolean };

/** What Google calls a person, as a name that fits the account page. */
function nameFrom(profile: { name?: string; email: string }): string {
  const name = profile.name?.trim() || profile.email.split("@")[0]!;
  // The cut can fall inside a surrogate pair.
  return name.slice(0, NAME_MAX).replace(/[\uD800-\uDBFF]$/, "").trim();
}

// Built per request. `origin` must come from a host that is registered in app_hosts (the caller
// checks); cookies are host-only, so an operator signs in once per host, or arrives with a
// handoff token from another host (auth/handoff.ts).
// `google` is given only by the routes that run sign-in with Google (signup-routes.tsx), so no other endpoint offers it.
export function createAuth(env: Pick<GatewayEnv, "DB" | "BETTER_AUTH_SECRET">, origin: string, google?: GoogleSignIn) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: [origin],
    database: drizzleAdapter(drizzle(env.DB), {
      provider: "sqlite",
      schema: { users: schema.users, session: schema.session, account: schema.account, verification: schema.verification },
    }),
    user: {
      modelName: "users",
      validateUserInfo: ({ user }) => (user.emailVerified ? undefined : { error: "email_not_verified" }),
    },
    account: {
      // Someone could take an address here before its owner arrives, so a matching address never joins two sign-ins.
      accountLinking: { enabled: false },
      updateAccountOnSignIn: false,
      // Starting a sign-in writes nothing to the database: anyone can do that.
      storeStateStrategy: "cookie",
    },
    databaseHooks: {
      account: {
        // Google is asked only who the person is, so its tokens have no later use.
        create: { before: async (account) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null } }) },
      },
    },
    ...(google && {
      socialProviders: {
        google: {
          clientId: google.clientId,
          clientSecret: google.clientSecret,
          disableSignUp: !google.signUp,
          includeGrantedScopes: false,
          prompt: "select_account" as const,
          mapProfileToUser: (profile) => ({ name: nameFrom(profile), image: undefined }),
        },
      },
      onAPIError: { errorURL: `${origin}/_gateway/login` },
    }),
    // The first owner is created by /_gateway/setup. Public sign-up must stay closed.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8 },
    advanced: { cookiePrefix: COOKIE_PREFIX },
    plugins: [handoffSession],
  });
}

export type Auth = ReturnType<typeof createAuth>;
