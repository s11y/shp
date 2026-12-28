import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { Ctx } from "../src/commands.ts";
import { FakeCloud } from "../src/fake-cloud.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
export const GATEWAY_SRC = path.join(here, "..", "..", "..", "apps", "gateway");
export const FIXTURE = path.join(here, "fixtures", "dummy-app");

export function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "shp-cli-"));
}

/** A fresh copy of the dummy app, optionally under another id. */
export function appDir(id = "dummy"): string {
  const dir = path.join(tempDir(), id);
  cpSync(FIXTURE, dir, { recursive: true });
  if (id !== "dummy") {
    const file = path.join(dir, "manifest.json");
    writeFileSync(file, readFileSync(file, "utf8").replace('"id": "dummy"', `"id": "${id}"`));
  }
  return dir;
}

export function makeCtx(fetchFn: typeof fetch = fetch): { ctx: Ctx; cloud: FakeCloud; home: string; logs: string[] } {
  const cloud = new FakeCloud();
  const logs: string[] = [];
  const home = path.join(tempDir(), ".shp");
  return { ctx: { runner: cloud, home, gatewaySrcDir: GATEWAY_SRC, log: (m) => logs.push(m), fetch: fetchFn, findDomainConflict: async () => undefined }, cloud, home, logs };
}

export const creates = (cloud: FakeCloud) => cloud.calls.filter((a) => (a[0] === "d1" && a[1] === "create") || (a[1] === "bucket" && a[2] === "create") || (a[0] === "kv" && a[2] === "create"));

/** Builds a tar by hand so tests can include entries our own writer refuses to produce. */
export function rawTarGz(entries: { name: string; type?: string; data?: string }[]): Buffer {
  const blocks: Buffer[] = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? "");
    const h = Buffer.alloc(512);
    h.write(e.name, 0, 100);
    h.write("0000644\0", 100);
    h.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    h.fill(0x20, 148, 156);
    h.write(e.type ?? "0", 156);
    h.write("ustar\0", 257);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

/** What the CLI remembers, as stored in the fake account's gateway D1. */
export function saved(cloud: FakeCloud, key: "placement" | "public_keys"): any {
  return JSON.parse((cloud.d1.get("shp-gateway")!.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string }).value);
}
