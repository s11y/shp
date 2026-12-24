// An in-memory stand-in for the Cloudflare account, driven through the same wrangler arguments the
// real runner receives. Used by the tests and by `--dry-run` (which plans against an empty account).
// D1 is real SQLite (node:sqlite), so the gateway migrations and our SQL are actually executed.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseJsonc } from "./jsonc.ts";
import type { RunResult, Runner } from "./runner.ts";

type Worker = { config: Record<string, any> };

export class FakeCloud implements Runner {
  calls: string[][] = [];
  d1 = new Map<string, { uuid: string; db: DatabaseSync; applied: Set<string> }>();
  r2 = new Set<string>();
  kv = new Map<string, string>(); // title -> id
  workers = new Map<string, Worker>();
  secrets = new Map<string, Map<string, string>>(); // worker -> name -> value
  /** The account's workers.dev subdomain, as printed in `wrangler deploy` output. */
  subdomain = "fake-account";

  /** Calls that change the account (everything except listing and reading). */
  get writes(): string[][] {
    return this.calls.filter((a) => !this.isRead(a));
  }

  private isRead(a: string[]): boolean {
    const j = a.slice(0, 3).join(" ");
    if (["whoami", "d1 list --json", "r2 bucket list", "kv namespace list", "secret list --format"].some((p) => j.startsWith(p))) return true;
    return a[0] === "d1" && a[1] === "execute" && a.some((x) => /^select /i.test(x));
  }

  wrangler(args: string[], opts?: { input?: string }): RunResult {
    this.calls.push(args);
    try {
      return { ok: true, out: this.handle(args, opts?.input) };
    } catch (e) {
      return { ok: false, out: e instanceof Error ? e.message : String(e) };
    }
  }

  private cfg(args: string[]): { file: string; json: Record<string, any> } {
    const i = args.indexOf("-c");
    if (i === -1) throw new Error("fake: -c <config> missing");
    const file = args[i + 1]!;
    return { file, json: parseJsonc(readFileSync(file, "utf8")) as Record<string, any> };
  }

  private database(name: string) {
    const db = this.d1.get(name);
    if (!db) throw new Error(`fake: no D1 named ${name}`);
    return db;
  }

  /** Dry-run only: pretend the gateway D1 exists with its migrations applied. */
  seedGateway(name: string, migrationsDir: string): void {
    this.d1.set(name, { uuid: randomUUID(), db: new DatabaseSync(":memory:"), applied: new Set() });
    this.applyMigrations(name, migrationsDir);
  }

  private applyMigrations(name: string, dir: string, only: (file: string) => boolean = () => true): string {
    const d = this.database(name);
    const done: string[] = [];
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql") && only(f)).sort()) {
      if (d.applied.has(f)) continue;
      d.db.exec(readFileSync(path.join(dir, f), "utf8").replaceAll("--> statement-breakpoint", ""));
      d.applied.add(f);
      done.push(f);
    }
    return done.length ? `applied ${done.join(", ")}` : "No migrations to apply!";
  }

  private handle(a: string[], input?: string): string {
    const [c0, c1, c2] = a;
    if (c0 === "whoami") return "logged in";
    if (c0 === "d1" && c1 === "list") return JSON.stringify([...this.d1].map(([name, v]) => ({ name, uuid: v.uuid })));
    if (c0 === "d1" && c1 === "create") {
      if (this.d1.has(c2!)) throw new Error(`fake: D1 ${c2} already exists`);
      this.d1.set(c2!, { uuid: randomUUID(), db: new DatabaseSync(":memory:"), applied: new Set() });
      return "created";
    }
    if (c0 === "d1" && c1 === "delete") {
      this.database(c2!);
      this.d1.delete(c2!);
      return "deleted";
    }
    if (c0 === "d1" && c1 === "migrations") {
      const { file, json } = this.cfg(a);
      const entry = (json.d1_databases ?? []).find((d: any) => d.database_name === a[3]);
      if (!entry?.migrations_dir) throw new Error(`fake: no migrations_dir for ${a[3]} in ${file}`);
      if (entry.database_id !== this.database(a[3]!).uuid) throw new Error(`fake: config database_id does not match ${a[3]}`);
      return this.applyMigrations(a[3]!, path.resolve(path.dirname(file), entry.migrations_dir));
    }
    if (c0 === "d1" && c1 === "execute") {
      const sql = a[a.indexOf("--command") + 1]!;
      const { db } = this.database(c2!);
      if (/^\s*select /i.test(sql)) return JSON.stringify([{ results: db.prepare(sql).all(), success: true }]);
      db.exec(sql);
      return JSON.stringify([{ results: [], success: true }]);
    }
    if (c0 === "r2" && c2 === "list") return [...this.r2].map((n) => `name:           ${n}\ncreation_date:  now\n`).join("\n");
    if (c0 === "r2" && c2 === "create") {
      this.r2.add(a[3]!);
      return "created";
    }
    if (c0 === "r2" && c2 === "delete") {
      if (!this.r2.delete(a[3]!)) throw new Error("fake: no such bucket");
      return "deleted";
    }
    if (c0 === "kv" && c2 === "list") return JSON.stringify([...this.kv].map(([title, id]) => ({ id, title })));
    if (c0 === "kv" && c2 === "create") {
      this.kv.set(a[3]!, randomUUID().replaceAll("-", ""));
      return "created";
    }
    if (c0 === "kv" && c2 === "delete") {
      const title = [...this.kv].find(([, id]) => id === a[a.indexOf("--namespace-id") + 1])?.[0];
      if (!title) throw new Error("fake: no such namespace");
      this.kv.delete(title);
      return "deleted";
    }
    if (c0 === "secret") {
      const { json } = this.cfg(a);
      // Like wrangler: secrets live on a deployed Worker.
      if (!this.workers.has(json.name)) throw new Error(`✘ [ERROR] Worker "${json.name}" not found.`);
      const store = this.secrets.get(json.name) ?? new Map();
      this.secrets.set(json.name, store);
      if (c1 === "list") return JSON.stringify([...store.keys()].map((name) => ({ name, type: "secret_text" })));
      if (c1 === "put") {
        store.set(a[2]!, input ?? "");
        return "ok";
      }
      if (c1 === "delete") {
        if (!store.delete(a[2]!)) throw new Error(`fake: secret ${a[2]} not found (10054)`);
        return "deleted";
      }
    }
    if (c0 === "deploy") {
      const { file, json } = this.cfg(a);
      for (const s of json.services ?? []) if (!this.workers.has(s.service)) throw new Error(`fake: service binding ${s.binding} targets missing worker ${s.service}`);
      for (const d of json.d1_databases ?? []) if (this.d1.get(d.database_name)?.uuid !== d.database_id) throw new Error(`fake: D1 ${d.database_name} id mismatch in ${file}`);
      for (const r of json.r2_buckets ?? []) if (!this.r2.has(r.bucket_name)) throw new Error(`fake: missing R2 ${r.bucket_name}`);
      for (const k of json.kv_namespaces ?? []) if (![...this.kv.values()].includes(k.id)) throw new Error(`fake: missing KV ${k.id}`);
      for (const r of json.routes ?? []) if (r.custom_domain && !/^[a-z0-9.-]+$/.test(r.pattern)) throw new Error(`fake: Custom Domain pattern must be a bare hostname: ${r.pattern}`);
      this.workers.set(json.name, { config: json });
      return `Deployed ${json.name}${json.workers_dev ? `\nhttps://${json.name}.${this.subdomain}.workers.dev` : ""}`;
    }
    if (c0 === "delete") {
      const name = a[1]!;
      for (const [other, w] of this.workers) {
        if ((w.config.services ?? []).some((s: any) => s.service === name) && other !== name) throw new Error(`fake: ${name} is still bound by ${other}`);
      }
      if (!this.workers.delete(name)) throw new Error(`Worker ${name} not found`);
      this.secrets.delete(name);
      return "deleted";
    }
    throw new Error(`fake: unsupported wrangler command: ${a.join(" ")}`);
  }
}
