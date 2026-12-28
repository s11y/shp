// The generated gateway deploy config and the gateway's app registry (D1 `apps` / `app_hosts`).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { bindingName, type AppManifest } from "@shp/app-sdk";
import { d1Execute, GATEWAY_DB, GATEWAY_WORKER, sqlString } from "./cloud.ts";
import { parseJsonc } from "./jsonc.ts";
import { must, type Runner } from "./runner.ts";
import type { State } from "./state.ts";

export type InstalledApp = { id: string; worker_name: string; version: string };

export const gatewayConfigPath = (home: string): string => path.join(home, "gateway", "wrangler.json");

export type GatewayPaths = { home: string; gatewaySrcDir: string };

/** The gateway's own host: `gateway.<domain>`, or `shp-gateway.<subdomain>.workers.dev` without a domain. */
export const gatewayHostname = (state: State): string => (state.mode === "domain" ? `gateway.${state.domain}` : `${GATEWAY_WORKER}.${state.workersSubdomain}.workers.dev`);

/** `<id>.<domain>`, or `<id>.<subdomain>.workers.dev` (the entry Worker `<id>` answers there). */
export const appHostname = (id: string, state: State): string => (state.mode === "domain" ? `${id}.${state.domain}` : `${id}.${state.workersSubdomain}.workers.dev`);

/** Placeholder used only for the first gateway deploy, which has to run before the real subdomain is known. */
export const UNKNOWN_SUBDOMAIN = "unknown";

const d1Binding = (p: GatewayPaths, database_id: string) => ({
  binding: "DB",
  database_name: GATEWAY_DB,
  database_id,
  migrations_dir: path.relative(path.dirname(gatewayConfigPath(p.home)), path.join(p.gatewaySrcDir, "migrations")),
});

/** A config that only declares the gateway D1: enough for migrations and SQL before the settings are known. */
export function writeDbConfig(p: GatewayPaths, databaseId: string): string {
  const file = path.join(path.dirname(gatewayConfigPath(p.home)), "db.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ name: GATEWAY_WORKER, d1_databases: [d1Binding(p, databaseId)] }, null, 2)}\n`);
  return file;
}

export function writeGatewayConfig(p: GatewayPaths, state: State, apps: InstalledApp[], customHosts: string[] = []): string {
  const base = parseJsonc(readFileSync(path.join(p.gatewaySrcDir, "wrangler.jsonc"), "utf8")) as Record<string, any>;
  const file = gatewayConfigPath(p.home);
  const rel = (target: string) => path.relative(path.dirname(file), path.join(p.gatewaySrcDir, target));
  const { $schema: _schema, ...rest } = base;
  const config = {
    ...rest,
    name: GATEWAY_WORKER,
    main: rel("src/index.ts"),
    d1_databases: [d1Binding(p, state.gatewayDbId)],
    services: [...apps].sort((a, b) => (a.id < b.id ? -1 : 1)).map((a) => ({ binding: bindingName(a.id), service: a.worker_name })),
    // Custom Domains take a bare hostname; wrangler finds the zone itself and fails if it is not on this account.
    ...(state.mode === "workers-dev" ? { workers_dev: true, preview_urls: false } : {}),
    routes: [
      ...(state.mode === "domain" ? [{ pattern: `*.${state.domain}/*`, zone_name: state.zone }] : []),
      ...[...new Set(customHosts)].sort().map((pattern) => ({ pattern, custom_domain: true })),
    ],
    vars: { ...rest.vars, GATEWAY_HOST: gatewayHostname(state) },
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

export const listApps = (r: Runner, config: string): InstalledApp[] => d1Execute(r, config, "SELECT id, worker_name, version FROM apps ORDER BY id") as InstalledApp[];

export function registerApp(r: Runner, config: string, app: { manifest: AppManifest; workerName: string; version: string; hostname: string }): void {
  const m = app.manifest;
  d1Execute(
    r,
    config,
    `INSERT INTO apps (id, name, worker_name, manifest, version) VALUES (${sqlString(m.id)}, ${sqlString(m.name)}, ${sqlString(app.workerName)}, ${sqlString(JSON.stringify(m))}, ${sqlString(app.version)}) ` +
      `ON CONFLICT(id) DO UPDATE SET name = excluded.name, worker_name = excluded.worker_name, manifest = excluded.manifest, version = excluded.version; ` +
      `INSERT INTO app_hosts (hostname, app_id, kind) VALUES (${sqlString(app.hostname)}, ${sqlString(m.id)}, 'subdomain') ` +
      `ON CONFLICT(hostname) DO UPDATE SET app_id = excluded.app_id, kind = excluded.kind`,
  );
}

export const unregisterApp = (r: Runner, config: string, id: string): void =>
  void d1Execute(r, config, `DELETE FROM app_hosts WHERE app_id = ${sqlString(id)}; DELETE FROM apps WHERE id = ${sqlString(id)}`);

export type CustomHost = { hostname: string; app_id: string };

export const listCustomHosts = (r: Runner, config: string, appId?: string): CustomHost[] =>
  d1Execute(r, config, `SELECT hostname, app_id FROM app_hosts WHERE kind = 'custom'${appId ? ` AND app_id = ${sqlString(appId)}` : ""} ORDER BY hostname`) as CustomHost[];

export const findHost = (r: Runner, config: string, hostname: string): { app_id: string; kind: string } | undefined =>
  d1Execute(r, config, `SELECT app_id, kind FROM app_hosts WHERE hostname = ${sqlString(hostname)}`)[0];

export const addCustomHost = (r: Runner, config: string, hostname: string, appId: string): void =>
  void d1Execute(r, config, `INSERT INTO app_hosts (hostname, app_id, kind) VALUES (${sqlString(hostname)}, ${sqlString(appId)}, 'custom') ON CONFLICT(hostname) DO NOTHING`);

export const removeCustomHost = (r: Runner, config: string, hostname: string): void =>
  void d1Execute(r, config, `DELETE FROM app_hosts WHERE hostname = ${sqlString(hostname)} AND kind = 'custom'`);

/** Migrate the gateway's D1, which the code deployed here expects, rebuild its service bindings and custom-domain routes from the registry, then deploy. `extraHosts` are routes to add before their registry row exists. */
export function syncGateway(r: Runner, p: GatewayPaths, state: State, log: (m: string) => void, extraHosts: string[] = []): void {
  const probe = writeGatewayConfig(p, state, []);
  must(r, ["d1", "migrations", "apply", GATEWAY_DB, "--remote", "-c", probe]);
  const apps = listApps(r, probe);
  const hosts = [...listCustomHosts(r, probe).map((h) => h.hostname), ...extraHosts];
  const config = writeGatewayConfig(p, state, apps, hosts);
  must(r, ["deploy", "-c", config]);
  log(`Deployed the gateway with ${apps.length} app binding(s): ${apps.map((a) => bindingName(a.id)).join(", ") || "none"}; ${new Set(hosts).size} custom domain(s).`);
}
