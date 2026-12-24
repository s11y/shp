import assert from "node:assert/strict";
import { test } from "node:test";
import { install, remove, setup, type Ctx } from "../src/commands.ts";
import { seedDryRun } from "../src/dry-run.ts";
import { FakeCloud } from "../src/fake-cloud.ts";
import { appDir, creates, makeCtx, saved, tempDir } from "./helpers.ts";

/** Another machine: the same account, an empty --home. */
const otherMachine = (ctx: Ctx): Ctx => ({ ...ctx, home: tempDir() });

async function adopted() {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain: "mine" });
  t.cloud.wrangler(["d1", "create", "old-db"]);
  t.cloud.wrangler(["r2", "bucket", "create", "old-files"]);
  await install(t.ctx, appDir(), { adopt: { d1: { DB: "old-db" }, r2: { FILES: "old-files" } } });
  t.cloud.calls.length = 0;
  return t;
}

const bindingsOf = (cloud: FakeCloud) => {
  const c = cloud.workers.get("shp-dummy")!.config;
  return { d1: c.d1_databases.map((d: any) => d.database_name), r2: c.r2_buckets.map((b: any) => b.bucket_name), keys: c.vars.SHP_IDENTITY_PUBLIC_KEYS };
};

test("another machine installs with only the account: same placement, keys and adopted resources", async () => {
  const t = await adopted();
  const first = bindingsOf(t.cloud);
  await install(otherMachine(t.ctx), appDir());
  assert.deepEqual(bindingsOf(t.cloud), first);
  assert.deepEqual(first.d1, ["old-db"]);
  assert.ok(!t.cloud.d1.has("shp-dummy--db") && !t.cloud.r2.has("shp-dummy--files"));
  assert.ok(t.logs.some((l) => l.includes("https://dummy.mine.workers.dev")));
});

test("setup from another machine keeps the settings and adoptions", async () => {
  const t = await adopted();
  const keys = saved(t.cloud, "public_keys");
  const other = otherMachine(t.ctx);
  await setup(other, { workersDev: true });
  assert.deepEqual(saved(t.cloud, "public_keys"), keys);
  assert.deepEqual(saved(t.cloud, "placement"), { mode: "workers-dev", workersSubdomain: "mine" });
  await install(other, appDir());
  assert.deepEqual(bindingsOf(t.cloud).d1, ["old-db"]);
});

test("purge from another machine keeps adopted resources and forgets the adoption", async () => {
  const t = await adopted();
  remove(otherMachine(t.ctx), "dummy", { purge: true });
  assert.ok(t.cloud.d1.has("old-db") && t.cloud.r2.has("old-files"));
  await install(t.ctx, appDir());
  assert.deepEqual(bindingsOf(t.cloud).d1, ["shp-dummy--db"]);
});

test("--rotate-key is refused, before the key changes, on a machine without the installed apps", async () => {
  const t = await adopted();
  const key = t.cloud.secrets.get("shp-gateway")!.get("IDENTITY_PRIVATE_KEY");
  const other = otherMachine(t.ctx);
  await assert.rejects(setup(other, { workersDev: true, rotateKey: true }), /dummy \(1\.2\.3\)/);
  assert.equal(t.cloud.secrets.get("shp-gateway")!.get("IDENTITY_PRIVATE_KEY"), key);

  await install(other, appDir());
  await setup(other, { workersDev: true, rotateKey: true });
  assert.equal(JSON.parse(bindingsOf(t.cloud).keys).length, 2);
  assert.deepEqual(bindingsOf(t.cloud).d1, ["old-db"]);
});

test("rotation does not bring back an app that another machine deleted", async () => {
  const t = await adopted();
  remove(otherMachine(t.ctx), "dummy", {});
  await setup(t.ctx, { workersDev: true, rotateKey: true });
  assert.ok(!t.cloud.workers.has("shp-dummy"));
});

test("a dry run starts from the real settings and writes nothing to the real account", async () => {
  const t = await adopted();
  const fake = new FakeCloud();
  const dry = { ...otherMachine(t.ctx), runner: fake };
  seedDryRun(fake, t.cloud, dry, dry.log);
  assert.deepEqual(t.cloud.writes, []);
  await install(dry, appDir());
  assert.deepEqual(bindingsOf(fake).d1, ["old-db"]);
  assert.deepEqual(creates(fake).map((a) => a.slice(0, 3).join(" ")), ["kv namespace create"]);
  assert.deepEqual(t.cloud.writes, []);
});
