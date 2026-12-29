// Look-before-you-act helpers over the wrangler runner. Each `ensure*` is safe to repeat.
import { must, parseJsonOutput, type Runner } from "./runner.ts";

export const GATEWAY_DB = "shp-gateway";
export const GATEWAY_WORKER = "shp-gateway";
/** The first label of the gateway's host. AppId reserves it, so no app can have it. */
export const GATEWAY_LABEL = "gateway";

export type D1 = { name: string; uuid: string };
export type Kv = { id: string; title: string };

export const listD1 = (r: Runner): D1[] => parseJsonOutput(must(r, ["d1", "list", "--json"])) as D1[];
export const listR2 = (r: Runner): string[] => [...must(r, ["r2", "bucket", "list"]).matchAll(/^\s*name:\s*(\S+)/gm)].map((m) => m[1]!);
export const listKv = (r: Runner): Kv[] => parseJsonOutput(must(r, ["kv", "namespace", "list"])) as Kv[];

export function ensureD1(r: Runner, name: string, log: (m: string) => void): string {
  let db = listD1(r).find((d) => d.name === name);
  if (db) {
    log(`D1 ${name} exists.`);
  } else {
    must(r, ["d1", "create", name]);
    db = listD1(r).find((d) => d.name === name);
    if (!db) throw new Error(`D1 ${name} was created but does not show up in "wrangler d1 list".`);
    log(`Created D1 ${name}.`);
  }
  return db.uuid;
}

export function ensureR2(r: Runner, name: string, log: (m: string) => void): void {
  if (listR2(r).includes(name)) return void log(`R2 ${name} exists.`);
  must(r, ["r2", "bucket", "create", name]);
  log(`Created R2 ${name}.`);
}

export function ensureKv(r: Runner, title: string, log: (m: string) => void): string {
  let ns = listKv(r).find((k) => k.title === title);
  if (ns) {
    log(`KV ${title} exists.`);
  } else {
    must(r, ["kv", "namespace", "create", title]);
    ns = listKv(r).find((k) => k.title === title);
    if (!ns) throw new Error(`KV ${title} was created but does not show up in "wrangler kv namespace list".`);
    log(`Created KV ${title}.`);
  }
  return ns.id;
}

/** Secret names on the config's Worker, or null when that Worker has never been deployed. */
export function secretNames(r: Runner, config: string): string[] | null {
  const res = r.wrangler(["secret", "list", "--format", "json", "-c", config]);
  if (!res.ok && /Worker "[^"]+" not found|\b10007\b/.test(res.out)) return null;
  if (!res.ok) throw new Error(`wrangler secret list -c ${config} failed:\n${res.out}`);
  return (parseJsonOutput(res.out) as { name: string }[]).map((s) => s.name);
}

export function adoptD1(r: Runner, name: string, log: (m: string) => void): string {
  const db = listD1(r).find((d) => d.name === name);
  if (!db) throw new Error(`D1 ${name} (adopted with --use-d1) does not exist on this account`);
  log(`Using existing D1 ${name}.`);
  return db.uuid;
}

export function adoptR2(r: Runner, name: string, log: (m: string) => void): void {
  if (!listR2(r).includes(name)) throw new Error(`R2 ${name} (adopted with --use-r2) does not exist on this account`);
  log(`Using existing R2 ${name}.`);
}

export function adoptKv(r: Runner, title: string, log: (m: string) => void): string {
  const ns = listKv(r).find((k) => k.title === title);
  if (!ns) throw new Error(`KV ${title} (adopted with --use-kv) does not exist on this account`);
  log(`Using existing KV ${title}.`);
  return ns.id;
}

export const putSecret = (r: Runner, config: string, name: string, value: string): void => void must(r, ["secret", "put", name, "-c", config], { input: value });

export const sqlString = (s: string): string => `'${s.replaceAll("'", "''")}'`;

/** `config` must declare the database `db`: wrangler resolves D1 names through it. */
export function d1Execute(r: Runner, config: string, sql: string, db: string = GATEWAY_DB): any[] {
  const out = parseJsonOutput(must(r, ["d1", "execute", db, "--remote", "--json", "--command", sql, "-c", config])) as { results?: any[] }[];
  return out.flatMap((o) => o.results ?? []);
}
