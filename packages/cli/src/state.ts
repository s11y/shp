// What the CLI remembers between runs. It lives in the gateway's own D1 (tables `settings` and `adoptions`),
// so another machine or CI needs only access to the Cloudflare account.
import { d1Execute, GATEWAY_DB, listD1, sqlString } from "./cloud.ts";
import { writeDbConfig, type GatewayPaths } from "./gateway.ts";
import type { Runner } from "./runner.ts";

/** Existing resources an app uses instead of `shp-<id>--<binding>`: binding name -> resource name. Never created, never purged. */
export type Adoption = { d1?: Record<string, string>; r2?: Record<string, string>; kv?: Record<string, string> };

export type Placement =
  | { mode: "domain"; domain: string; zone: string }
  /** Whatever has no custom domain answers at `<name>.<workersSubdomain>.workers.dev`, through an entry Worker. `gatewayHost` is the gateway's own custom domain. */
  | { mode: "workers-dev"; workersSubdomain: string; gatewayHost?: string };

export type Settings = Placement & {
  /** Newest first. Apps verify against all of them so a key rotation does not log anyone out. */
  publicKeys: JsonWebKey[];
};

export type State = Settings & {
  /** Looked up by name on every run, never stored. */
  gatewayDbId: string;
  adopt: Record<string, Adoption>;
};

/** `config` in the functions below is any wrangler config that declares the gateway D1. */
export function readSettings(r: Runner, config: string): Settings | undefined {
  let rows: { key: string; value: string }[];
  try {
    rows = d1Execute(r, config, "SELECT key, value FROM settings");
  } catch (e) {
    // The gateway D1 exists but `shp setup` has not applied the migration that adds the table.
    if (e instanceof Error && /no such table: settings/.test(e.message)) return undefined;
    throw e;
  }
  const values = new Map(rows.map((row) => [row.key, JSON.parse(row.value)]));
  const placement = values.get("placement") as Placement | undefined;
  return placement && { ...placement, publicKeys: values.get("public_keys") as JsonWebKey[] };
}

/** One statement, so placement and keys are saved together or not at all. */
export function writeSettings(r: Runner, config: string, s: Settings): void {
  const placement: Placement = s.mode === "domain" ? { mode: s.mode, domain: s.domain, zone: s.zone } : { mode: s.mode, workersSubdomain: s.workersSubdomain, gatewayHost: s.gatewayHost };
  const row = (key: string, value: unknown) => `(${sqlString(key)}, ${sqlString(JSON.stringify(value))})`;
  d1Execute(r, config, `INSERT INTO settings (key, value) VALUES ${row("placement", placement)}, ${row("public_keys", s.publicKeys)} ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
}

export function readAdoptions(r: Runner, config: string): Record<string, Adoption> {
  const rows = d1Execute(r, config, "SELECT app_id, kind, binding, resource_name FROM adoptions") as { app_id: string; kind: keyof Adoption; binding: string; resource_name: string }[];
  const out: Record<string, Adoption> = {};
  for (const row of rows) ((out[row.app_id] ??= {})[row.kind] ??= {})[row.binding] = row.resource_name;
  return out;
}

/** Adds to what the app already adopted; a binding named again gets the new resource. */
export function saveAdoption(r: Runner, config: string, appId: string, adopt: Adoption): void {
  const rows = (["d1", "r2", "kv"] as const).flatMap((kind) =>
    Object.entries(adopt[kind] ?? {}).map(([binding, name]) => `(${[appId, kind, binding, name].map(sqlString).join(", ")})`),
  );
  if (!rows.length) return;
  d1Execute(r, config, `INSERT INTO adoptions (app_id, kind, binding, resource_name) VALUES ${rows.join(", ")} ON CONFLICT(app_id, kind, binding) DO UPDATE SET resource_name = excluded.resource_name`);
}

export const forgetAdoptions = (r: Runner, config: string, appId: string): void => void d1Execute(r, config, `DELETE FROM adoptions WHERE app_id = ${sqlString(appId)}`);

/** Reads only. Undefined when `shp setup` has not finished on this account. */
export function findState(r: Runner, p: GatewayPaths): State | undefined {
  const db = listD1(r).find((d) => d.name === GATEWAY_DB);
  if (!db) return undefined;
  const config = writeDbConfig(p, db.uuid);
  const settings = readSettings(r, config);
  return settings && { ...settings, gatewayDbId: db.uuid, adopt: readAdoptions(r, config) };
}

export function requireState(r: Runner, p: GatewayPaths): State {
  const state = findState(r, p);
  if (!state) throw new Error("The gateway is not set up on this Cloudflare account. Run `shp setup --domain <apps domain>` or `shp setup --workers-dev` first.");
  return state;
}
