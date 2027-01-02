// `shp signup`: whether anyone with a Google account may sign up for a space of their own in an app.
// The gateway reads the setting on every request (apps/gateway/src/auth/signup.ts), so nothing is deployed here.
import { AppId, parseManifest } from "@shp/app-sdk";
import { d1Execute, GATEWAY_WORKER, secretNames, sqlString } from "./cloud.ts";
import type { Ctx } from "./commands.ts";
import { gatewayHostname, writeDbConfig } from "./gateway.ts";
import { must } from "./runner.ts";
import { requireState } from "./state.ts";

const GOOGLE_SECRETS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];

function httpsUrl(raw: string | undefined, flag: string): string {
  const url = raw && URL.canParse(raw) ? new URL(raw) : undefined;
  if (url?.protocol !== "https:") throw new Error(`signup enable needs ${flag} <https URL>${raw ? `, got "${raw}"` : ""}`);
  return url.href;
}

export type SignupOptions = { termsUrl?: string; privacyUrl?: string; termsVersion?: string };

export function signupEnable(ctx: Ctx, rawId: string, opts: SignupOptions): void {
  const { runner, log } = ctx;
  const appId = AppId.parse(rawId);
  const termsUrl = httpsUrl(opts.termsUrl, "--terms-url");
  const privacyUrl = httpsUrl(opts.privacyUrl, "--privacy-url");
  const termsVersion = opts.termsVersion?.trim();
  if (!termsVersion) throw new Error("signup enable needs --terms-version <version>, the name under which each person's agreement is recorded");

  must(runner, ["whoami"]);
  const state = requireState(runner, ctx);
  const config = writeDbConfig(ctx, state.gatewayDbId);
  const row = d1Execute(runner, config, `SELECT manifest FROM apps WHERE id = ${sqlString(appId)}`)[0] as { manifest: string } | undefined;
  if (!row) throw new Error(`App "${appId}" is not installed`);
  const manifest = parseManifest(JSON.parse(row.manifest));
  if (!manifest.spaces || manifest.access !== "members" || !manifest.admin) {
    throw new Error(`App "${appId}" cannot take sign-ups: its manifest needs spaces: true, access: "members" and an admin path`);
  }
  const existing = secretNames(runner, config) ?? [];
  const missing = GOOGLE_SECRETS.filter((name) => !existing.includes(name));
  if (missing.length) {
    throw new Error(
      `The gateway has no ${missing.join(" and ")}. Create an OAuth client at https://console.cloud.google.com/auth/clients with the redirect URI\n\n  https://${gatewayHostname(state)}/_gateway/api/auth/callback/google\n\nthen run:\n\n${missing.map((name) => `  npx wrangler secret put ${name} --name ${GATEWAY_WORKER}`).join("\n")}`,
    );
  }
  const value = sqlString(JSON.stringify({ appId, termsUrl, privacyUrl, termsVersion }));
  d1Execute(runner, config, `INSERT INTO settings (key, value) VALUES ('signup', ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  log(`Anyone with a Google account can now sign up for ${appId}: https://${gatewayHostname(state)}/_gateway/login`);
}

export function signupDisable(ctx: Ctx): void {
  const { runner, log } = ctx;
  must(runner, ["whoami"]);
  const state = requireState(runner, ctx);
  d1Execute(runner, writeDbConfig(ctx, state.gatewayDbId), "DELETE FROM settings WHERE key = 'signup'");
  log("Nobody new can sign up. Those who signed up can still sign in.");
}
