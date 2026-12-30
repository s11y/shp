import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AppId, generateKeyPair, parseManifest, resourceName, workerName, type AppManifest } from "@shp/app-sdk";
import { adoptD1, adoptKv, adoptR2, ensureD1, ensureKv, ensureR2, GATEWAY_DB, GATEWAY_LABEL, GATEWAY_WORKER, listD1, listKv, listR2, putSecret, secretNames } from "./cloud.ts";
import type { DomainConflict, FindDomainConflict } from "./custom-domain.ts";
import { deleteEntryWorker, deployEntryWorker } from "./entry-worker.ts";
import { addCustomHost, addSubdomainHost, appHostname, findHost, gatewayConfigPath, gatewayCustomHost, listCustomHosts, removeCustomHost, removeSubdomainHost, gatewayHostname, listApps, registerApp, retireGatewayEntry, syncGateway, unregisterApp, UNKNOWN_SUBDOMAIN, writeDbConfig, writeGatewayConfig, type GatewayPaths } from "./gateway.ts";
import { parseJsonc } from "./jsonc.ts";
import { must, type Runner } from "./runner.ts";
import { fromDir, PACKAGE_NAME, resolveSource, toTarGz, type Source } from "./source.ts";
import { forgetAdoptions, readAdoptions, readSettings, requireState, saveAdoption, writeSettings, type Adoption, type State } from "./state.ts";
import { safeRelPath } from "./tar.ts";

export type Ctx = GatewayPaths & { runner: Runner; log: (message: string) => void; fetch: typeof fetch; findDomainConflict: FindDomainConflict };

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

// ---------------------------------------------------------------- setup

export type SetupOptions = { domain?: string; zone?: string; workersDev?: boolean; subdomain?: string; rotateKey?: boolean; newToken?: boolean };

type Placement = { mode: "domain"; domain: string; zone: string } | { mode: "workers-dev"; workersSubdomain?: string };

function placementOf(opts: SetupOptions): Placement {
  if (opts.workersDev && opts.domain) throw new Error("--workers-dev and --domain cannot be used together");
  if (opts.workersDev) {
    const sub = opts.subdomain?.toLowerCase();
    if (sub !== undefined && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(sub)) throw new Error(`"${opts.subdomain}" is not a workers.dev subdomain`);
    return { mode: "workers-dev", workersSubdomain: sub };
  }
  if (!opts.domain) throw new Error("setup needs --domain <apps domain> or --workers-dev");
  if (opts.subdomain) throw new Error("--subdomain only goes with --workers-dev");
  const domain = opts.domain.toLowerCase();
  if (!HOSTNAME.test(domain)) throw new Error(`"${opts.domain}" is not a valid domain`);
  // Default zone: the last two labels. Pass --zone for zones like example.co.jp.
  const zone = (opts.zone ?? domain.split(".").slice(-2).join(".")).toLowerCase();
  if (domain !== zone && !domain.endsWith(`.${zone}`)) throw new Error(`Domain ${domain} is not inside zone ${zone}`);
  return { mode: "domain", domain, zone };
}

/**
 * The account's workers.dev subdomain: wrangler has no command that prints it, but `wrangler deploy`
 * prints the Worker's URL, so deploy the gateway once and read it from there.
 */
function discoverWorkersSubdomain(ctx: Ctx, config: string): string {
  const out = must(ctx.runner, ["deploy", "-c", config]);
  const found = new RegExp(`https://${GATEWAY_WORKER}\\.([a-z0-9-]+)\\.workers\\.dev`).exec(out);
  if (!found) throw new Error(`Could not read the workers.dev subdomain from the deploy output. Run again with --subdomain <name> (the part after "${GATEWAY_WORKER}." in the Worker's URL).\n${out}`);
  ctx.log(`workers.dev subdomain: ${found[1]}`);
  return found[1]!;
}

export async function setup(ctx: Ctx, opts: SetupOptions): Promise<void> {
  const placement = placementOf(opts);
  const { runner, log } = ctx;

  must(runner, ["whoami"]);
  const gatewayDbId = ensureD1(runner, GATEWAY_DB, log);
  const db = writeDbConfig(ctx, gatewayDbId);
  must(runner, ["d1", "migrations", "apply", GATEWAY_DB, "--remote", "-c", db]);
  log("Gateway migrations applied.");

  const previous = readSettings(runner, db);
  if (previous && previous.mode !== placement.mode) throw new Error(`The gateway is already set up in ${previous.mode} mode; switching to ${placement.mode} mode is not supported.`);
  const carried = { publicKeys: previous?.publicKeys ?? [], adopt: readAdoptions(runner, db), gatewayDbId };
  const knownSubdomain = previous?.mode === "workers-dev" && previous.workersSubdomain !== UNKNOWN_SUBDOMAIN ? previous.workersSubdomain : undefined;
  let state: State =
    placement.mode === "domain"
      ? { mode: "domain", domain: placement.domain, zone: placement.zone, ...carried }
      : { mode: "workers-dev", workersSubdomain: placement.workersSubdomain ?? knownSubdomain ?? UNKNOWN_SUBDOMAIN, gatewayHost: previous?.mode === "workers-dev" ? previous.gatewayHost : undefined, ...carried };
  const config = writeGatewayConfig(ctx, state, []);
  // Rotation redeploys every installed app from its package on this machine, so check they are all here before touching the key.
  const redeploy = opts.rotateKey ? stagedInstalledApps(ctx, config) : [];

  // `wrangler secret put` needs the Worker to exist, so the first run deploys the gateway before its secrets.
  let existing = secretNames(runner, config);
  let deployedFirst = false;
  if (existing === null) {
    syncGateway(runner, ctx, state, log);
    existing = [];
    deployedFirst = true;
  }
  const rotated = opts.rotateKey || !existing.includes("IDENTITY_PRIVATE_KEY");
  if (rotated) {
    const pair = await generateKeyPair();
    putSecret(runner, config, "IDENTITY_PRIVATE_KEY", JSON.stringify(pair.privateKey));
    state.publicKeys = [pair.publicKey, ...(opts.rotateKey ? state.publicKeys.slice(0, 1) : [])];
    log(opts.rotateKey ? "Rotated the identity key." : "Set IDENTITY_PRIVATE_KEY.");
  } else if (state.publicKeys.length === 0) {
    throw new Error(`IDENTITY_PRIVATE_KEY is set on the gateway but its database has no public key (the private key cannot be read back). Run again with --rotate-key.`);
  } else {
    log("IDENTITY_PRIVATE_KEY already set; keeping it.");
  }
  if (!existing.includes("BETTER_AUTH_SECRET")) {
    putSecret(runner, config, "BETTER_AUTH_SECRET", randomBytes(32).toString("base64url"));
    log("Set BETTER_AUTH_SECRET.");
  }
  writeSettings(runner, db, state);

  let token: string | undefined;
  if (opts.newToken || !existing.includes("SETUP_TOKEN")) {
    token = randomBytes(32).toString("base64url");
    putSecret(runner, config, "SETUP_TOKEN", token);
    log("Set SETUP_TOKEN.");
  } else {
    log("SETUP_TOKEN already set.");
  }

  let changed = !deployedFirst;
  if (state.mode === "workers-dev" && state.workersSubdomain === UNKNOWN_SUBDOMAIN) {
    state = { ...state, workersSubdomain: discoverWorkersSubdomain(ctx, config) };
    writeSettings(runner, db, state);
    changed = true;
  }

  if (rotated && opts.rotateKey) {
    for (const id of redeploy) await deployStaged(ctx, state, id, { gateway: false, entry: false });
    changed = true;
  }
  // Secrets apply to the deployed Worker without a redeploy, so a gateway deployed just above is current.
  if (changed) syncGateway(runner, ctx, state, log);

  if (state.mode === "domain") {
    const zone = state.zone;
    const record = `*.${state.domain}`.slice(0, -zone.length - 1);
    log(`\nDNS: the route *.${state.domain}/* needs a proxied wildcard record in zone ${zone}: AAAA  ${record}  100::  (proxied). wrangler cannot create it.`);
  }
  if (token) {
    log(`Open this URL once to create the owner account:\n\n  https://${gatewayHostname(state)}/_gateway/setup?token=${token}\n`);
  } else log("SETUP_TOKEN was set in an earlier run and cannot be read back. Run `shp setup --new-token` for a new setup URL.");
}

// ---------------------------------------------------------------- install / deploy

const appsDir = (home: string) => path.join(home, "apps");

const stagedVersion = (stageDir: string): string => readFileSync(path.join(stageDir, "version.txt"), "utf8").trim();

/** The installed apps (the registry, not this machine's files), provided each one's package here is the installed version. */
function stagedInstalledApps(ctx: Ctx, config: string): AppId[] {
  const apps = listApps(ctx.runner, config);
  const missing = apps.filter((a) => {
    const dir = path.join(appsDir(ctx.home), a.id);
    return !existsSync(path.join(dir, "version.txt")) || stagedVersion(dir) !== a.version;
  });
  if (missing.length) {
    throw new Error(`--rotate-key redeploys every app, and this machine does not have the installed version of: ${missing.map((a) => `${a.id} (${a.version})`).join(", ")}. Run \`shp install\` for them here first.`);
  }
  return apps.map((a) => AppId.parse(a.id));
}

/** Validates the package and writes it under <home>/apps/<id>. Touches nothing on Cloudflare. */
export function stage(home: string, source: Source): { manifest: AppManifest; dir: string; version: string } {
  const manifest = parseManifest(source.manifest);
  const hasConfig = ["worker/wrangler.json", "worker/wrangler.jsonc"].some((f) => source.files.has(f));
  if (!hasConfig) throw new Error("Package has no worker/wrangler.json or worker/wrangler.jsonc");
  const version = source.version || "unknown";
  const dir = path.join(appsDir(home), manifest.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const write = (rel: string, data: string | Buffer) => {
    const target = path.join(dir, safeRelPath(rel));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, data);
  };
  write("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  write("version.txt", `${version}\n`);
  for (const [rel, data] of source.files) write(rel, data);
  return { manifest, dir, version };
}

export type InstallOptions = { version?: string; adopt?: Adoption };

/** Records which existing resources the app's bindings use, so later installs keep using them. */
function adoptResources(state: State, manifest: AppManifest, adopt: Adoption): void {
  for (const kind of ["d1", "r2", "kv"] as const) {
    for (const binding of Object.keys(adopt[kind] ?? {})) {
      if (!manifest.resources[kind]?.includes(binding)) throw new Error(`${manifest.id} declares no ${kind.toUpperCase()} binding ${binding}`);
    }
  }
  const current = state.adopt[manifest.id] ?? {};
  state.adopt = { ...state.adopt, [manifest.id]: { d1: { ...current.d1, ...adopt.d1 }, r2: { ...current.r2, ...adopt.r2 }, kv: { ...current.kv, ...adopt.kv } } };
}

export async function install(ctx: Ctx, arg: string, opts: InstallOptions = {}): Promise<void> {
  const source = await resolveSource(arg, ctx.fetch, opts);
  const { manifest } = stage(ctx.home, source);
  must(ctx.runner, ["whoami"]);
  const state = requireState(ctx.runner, ctx);
  // `<id>` is the entry Worker's name in workers.dev mode; `shp-*` names belong to the gateway and the app Workers.
  if (state.mode === "workers-dev" && manifest.id.startsWith("shp-")) throw new Error(`App id "${manifest.id}" cannot start with "shp-" in workers.dev mode (its entry Worker would collide with shp's own Workers)`);
  if (opts.adopt) {
    adoptResources(state, manifest, opts.adopt);
    saveAdoption(ctx.runner, writeDbConfig(ctx, state.gatewayDbId), manifest.id, opts.adopt);
  }
  await deployStaged(ctx, state, manifest.id, { gateway: true, entry: true });
  const custom = listCustomHosts(ctx.runner, writeDbConfig(ctx, state.gatewayDbId), manifest.id).find((h) => !h.publicOnly);
  ctx.log(`\nInstalled ${manifest.id}: https://${custom?.hostname ?? appHostname(manifest.id, state)}`);
  const missing = (manifest.secrets ?? []).filter((s) => !(secretNames(ctx.runner, appConfigPath(ctx.home, manifest.id)) ?? []).includes(s));
  if (missing.length) ctx.log(`Set these app secrets: ${missing.map((s) => `wrangler secret put ${s} --name ${workerName(manifest.id)}`).join("; ")}`);
}

const appConfigPath = (home: string, id: string) => path.join(appsDir(home), id, "worker", "wrangler.shp.json");

type Ids = { d1: { binding: string; name: string; id: string }[]; r2: { binding: string; name: string }[]; kv: { binding: string; id: string }[] };

function ensureResources(ctx: Ctx, manifest: AppManifest, adopt: Adoption = {}): Ids {
  const { runner, log } = ctx;
  const res = manifest.resources;
  const name = (b: string) => resourceName(manifest.id, b);
  return {
    d1: (res.d1 ?? []).map((binding) => {
      const existing = adopt.d1?.[binding];
      return existing ? { binding, name: existing, id: adoptD1(runner, existing, log) } : { binding, name: name(binding), id: ensureD1(runner, name(binding), log) };
    }),
    r2: (res.r2 ?? []).map((binding) => {
      const existing = adopt.r2?.[binding];
      if (existing) return (adoptR2(runner, existing, log), { binding, name: existing });
      return (ensureR2(runner, name(binding), log), { binding, name: name(binding) });
    }),
    kv: (res.kv ?? []).map((binding) => {
      const existing = adopt.kv?.[binding];
      return { binding, id: existing ? adoptKv(runner, existing, log) : ensureKv(runner, name(binding), log) };
    }),
  };
}

function migrationsDir(stageDir: string, binding: string, d1Count: number): string | undefined {
  const own = path.join(stageDir, "migrations", binding);
  if (existsSync(own)) return `../migrations/${binding}`;
  if (d1Count === 1 && existsSync(path.join(stageDir, "migrations"))) return "../migrations";
  return undefined;
}

/** Everything after staging: resources, migrations, app deploy, registry, gateway. Safe to repeat. */
export async function deployStaged(ctx: Ctx, state: State, id: string, opts: { gateway: boolean; entry: boolean }): Promise<void> {
  const { runner, log } = ctx;
  const stageDir = path.join(appsDir(ctx.home), id);
  const manifest = parseManifest(JSON.parse(readFileSync(path.join(stageDir, "manifest.json"), "utf8")));
  const version = stagedVersion(stageDir);
  const userConfigFile = ["wrangler.json", "wrangler.jsonc"].map((f) => path.join(stageDir, "worker", f)).find((f) => existsSync(f))!;
  const user = parseJsonc(readFileSync(userConfigFile, "utf8")) as Record<string, any>;

  const ids = ensureResources(ctx, manifest, state.adopt[id]);
  // `secrets.required` would make wrangler refuse to deploy before the operator has set them; the manifest lists them instead.
  const { routes: _r, route: _r2, $schema: _s, secrets: _secrets, ...rest } = user;
  const config = {
    ...rest,
    name: workerName(manifest.id),
    workers_dev: false,
    preview_urls: false,
    d1_databases: ids.d1.map((d) => ({ binding: d.binding, database_name: d.name, database_id: d.id, migrations_dir: migrationsDir(stageDir, d.binding, ids.d1.length) })),
    r2_buckets: ids.r2.map((b) => ({ binding: b.binding, bucket_name: b.name })),
    kv_namespaces: ids.kv.map((k) => ({ binding: k.binding, id: k.id })),
    vars: { ...(user.vars ?? {}), SHP_IDENTITY_PUBLIC_KEYS: JSON.stringify(state.publicKeys) },
  };
  const configFile = appConfigPath(ctx.home, id);
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);

  for (const d of config.d1_databases) {
    if (!d.migrations_dir) continue;
    must(runner, ["d1", "migrations", "apply", d.database_name, "--remote", "-c", configFile]);
    log(`Migrations applied to ${d.database_name}.`);
  }
  must(runner, ["deploy", "-c", configFile]);
  log(`Deployed ${config.name}.`);

  registerApp(runner, writeGatewayConfig(ctx, state, []), { manifest, workerName: config.name, version, hostname: state.mode === "domain" ? appHostname(manifest.id, state) : undefined });
  if (opts.gateway) syncGateway(runner, ctx, state, log);
  if (opts.entry) syncAppEntry(ctx, state, manifest.id, hasMainCustomHost(ctx, state, manifest.id));
}

/** Whether the app has a custom domain that serves the whole app, not only its public pages. `except` leaves one host out. */
const hasMainCustomHost = (ctx: Ctx, state: State, id: string, except?: string): boolean =>
  listCustomHosts(ctx.runner, writeDbConfig(ctx, state.gatewayDbId), id).some((h) => !h.publicOnly && h.hostname !== except);

/**
 * In workers.dev mode an app answers on workers.dev only while it has no main custom domain. The `subdomain`
 * row says that the Worker `<id>` is ours, so without the row a Worker with that name is left alone.
 */
function syncAppEntry(ctx: Ctx, state: State, id: string, hasMainDomain: boolean): void {
  if (state.mode !== "workers-dev") return;
  const { runner, log } = ctx;
  const config = writeDbConfig(ctx, state.gatewayDbId);
  const hostname = appHostname(id, state);
  if (!hasMainDomain) {
    addSubdomainHost(runner, config, hostname, id);
    deployEntryWorker(runner, ctx.home, id, log);
  } else if (findHost(runner, config, hostname)) {
    deleteEntryWorker(runner, id, log);
    removeSubdomainHost(runner, config, hostname);
  }
}

// ---------------------------------------------------------------- delete

export function remove(ctx: Ctx, rawId: string, opts: { purge?: boolean }): void {
  const id = AppId.parse(rawId);
  const { runner, log } = ctx;
  must(runner, ["whoami"]);
  const state = requireState(runner, ctx);
  const config = writeGatewayConfig(ctx, state, []);

  if (state.mode === "workers-dev" && findHost(runner, config, appHostname(id, state))) deleteEntryWorker(runner, id, log); // first: it is the public door
  unregisterApp(runner, config, id);
  syncGateway(runner, ctx, state, log); // the gateway must stop binding the Worker before it can be deleted

  const worker = workerName(id);
  const deleted = runner.wrangler(["delete", worker, "--force"]);
  if (deleted.ok) log(`Deleted Worker ${worker}.`);
  else if (/not found|does not exist|10007/i.test(deleted.out)) log(`Worker ${worker} is already gone.`);
  else throw new Error(`wrangler delete failed:\n${deleted.out}`);

  if (opts.purge) {
    // Binding names are upper-case identifiers, so `shp-foo--bar--x` (app `foo--bar`) never matches app `foo`.
    const mine = (n: string) => new RegExp(`^shp-${id}--[a-z0-9_]+$`).test(n);
    for (const [kind, names] of Object.entries(state.adopt[id] ?? {})) for (const name of Object.values(names)) log(`Kept ${kind.toUpperCase()} ${name}: adopted, not created by shp.`);
    forgetAdoptions(runner, config, id);
    for (const d of listD1(runner).filter((d) => mine(d.name))) (must(runner, ["d1", "delete", d.name, "-y"]), log(`Deleted D1 ${d.name}.`));
    for (const b of listR2(runner).filter(mine)) (must(runner, ["r2", "bucket", "delete", b]), log(`Deleted R2 ${b}.`));
    for (const k of listKv(runner).filter((k) => mine(k.title))) (must(runner, ["kv", "namespace", "delete", "--namespace-id", k.id, "-y"]), log(`Deleted KV ${k.title}.`));
  } else {
    log(`Kept ${id}'s D1, R2 and KV data. Use --purge to delete it.`);
  }
  rmSync(path.join(appsDir(ctx.home), id), { recursive: true, force: true });
}

// ---------------------------------------------------------------- custom domains

export function validateCustomHostname(raw: string, state: State): string {
  if (raw !== raw.toLowerCase()) throw new Error(`"${raw}" must be lowercase`);
  if (!HOSTNAME.test(raw)) throw new Error(`"${raw}" is not a bare hostname (no scheme, path, port or wildcard)`);
  if (raw.endsWith(".workers.dev")) throw new Error(`"${raw}" is a workers.dev hostname; those are managed by \`shp install\``);
  if (state.mode === "domain" && (raw === state.domain || raw.endsWith(`.${state.domain}`))) throw new Error(`"${raw}" is under the apps domain ${state.domain}; app subdomains are managed by \`shp install\``);
  return raw;
}

const conflictMessage = (hostname: string, conflict: DomainConflict): string =>
  conflict.kind === "worker"
    ? `${hostname} is already a Custom Domain of the Worker "${conflict.service}". Nothing was changed. Remove it from that Worker in the Cloudflare dashboard, or choose another hostname.`
    : `${hostname} already has a DNS record, and adding it here would replace that record. Nothing was changed. If nothing uses the record, delete it in the Cloudflare dashboard (DNS > Records) and run this again. Otherwise choose another hostname.`;

/** Deploys the gateway with the route first, then records the host, so a failed deploy (zone not on this account) leaves no row. */
export async function domainAdd(ctx: Ctx, rawId: string, rawHost: string, opts: { public?: boolean } = {}): Promise<void> {
  const id = rawId === GATEWAY_LABEL ? GATEWAY_LABEL : AppId.parse(rawId);
  const publicOnly = opts.public ?? false;
  if (id === GATEWAY_LABEL && publicOnly) throw new Error("--public is for an app's domain: the gateway has no public pages");
  const { runner, log } = ctx;
  must(runner, ["whoami"]);
  const state = requireState(runner, ctx);
  const hostname = validateCustomHostname(rawHost, state);
  const config = writeGatewayConfig(ctx, state, []);
  if (id === GATEWAY_LABEL && state.mode === "domain") throw new Error(`The gateway already answers at ${gatewayHostname(state)}`);
  if (id !== GATEWAY_LABEL && !listApps(runner, config).some((a) => a.id === id)) throw new Error(`App "${id}" is not installed`);
  const owner = hostname === gatewayCustomHost(state) ? GATEWAY_LABEL : findHost(runner, config, hostname)?.app_id;
  if (owner && owner !== id) throw new Error(`${hostname} already belongs to ${owner === GATEWAY_LABEL ? "the gateway" : `app "${owner}"`}`);
  const conflict = await ctx.findDomainConflict(hostname);
  if (conflict) throw new Error(conflictMessage(hostname, conflict));
  if (id === GATEWAY_LABEL) {
    const next = { ...state, gatewayHost: hostname };
    syncGateway(runner, ctx, next, log);
    writeSettings(runner, config, next);
    retireGatewayEntry(runner, config, log);
  } else {
    syncGateway(runner, ctx, state, log, [hostname]);
    const main = !publicOnly || hasMainCustomHost(ctx, state, id, hostname);
    // A main domain turned public: bring workers.dev back first, so the app always has a main host.
    if (!main) syncAppEntry(ctx, state, id, false);
    addCustomHost(runner, config, hostname, id, publicOnly);
    if (main) syncAppEntry(ctx, state, id, true);
  }
  log(`${hostname} -> ${id}${publicOnly ? " (public pages only)" : ""}`);
}

export function domainRemove(ctx: Ctx, rawHost: string): void {
  const { runner, log } = ctx;
  must(runner, ["whoami"]);
  const state = requireState(runner, ctx);
  const hostname = validateCustomHostname(rawHost, state);
  const config = writeGatewayConfig(ctx, state, []);
  if (hostname === gatewayCustomHost(state)) {
    const next = { ...state, gatewayHost: undefined };
    syncGateway(runner, ctx, next, log);
    writeSettings(runner, config, next);
    return;
  }
  const row = findHost(runner, config, hostname);
  // Its last main custom domain: bring workers.dev back first, so the app always has a main host.
  if (row && !hasMainCustomHost(ctx, state, row.app_id, hostname)) syncAppEntry(ctx, state, row.app_id, false);
  if (!row) log(`${hostname} is not registered; redeploying to make sure no route remains.`);
  removeCustomHost(runner, config, hostname);
  syncGateway(runner, ctx, state, log);
}

export function domainList(ctx: Ctx, rawId?: string): void {
  const state = requireState(ctx.runner, ctx);
  const own = gatewayCustomHost(state);
  const rows = [
    ...(own && (!rawId || rawId === GATEWAY_LABEL) ? [{ hostname: own, app_id: GATEWAY_LABEL, publicOnly: false }] : []),
    ...(rawId === GATEWAY_LABEL ? [] : listCustomHosts(ctx.runner, writeGatewayConfig(ctx, state, []), rawId ? AppId.parse(rawId) : undefined)),
  ];
  ctx.log(rows.length ? rows.map((r) => `${r.hostname}\t${r.app_id}${r.publicOnly ? "\tpublic" : ""}`).join("\n") : "No custom domains.");
}

// ---------------------------------------------------------------- release

export async function release(ctx: Pick<Ctx, "log">, dir: string, opts: { version?: string; out?: string }): Promise<string> {
  const source = await fromDir(dir, opts);
  const manifest = parseManifest(source.manifest);
  if (!["worker/wrangler.json", "worker/wrangler.jsonc"].some((f) => source.files.has(f))) throw new Error("worker/wrangler.json(c) not found. Build the app first.");
  const out = path.resolve(opts.out ?? path.join(dir, PACKAGE_NAME));
  writeFileSync(out, toTarGz({ ...source, manifest }));
  ctx.log(`Wrote ${out} (${manifest.id} ${source.version ?? "no version"}, ${source.files.size} files).`);
  return out;
}

export { gatewayConfigPath };
