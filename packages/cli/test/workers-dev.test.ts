import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { domainAdd, domainList, domainRemove, install, remove, setup } from "../src/commands.ts";
import { wranglerRunner } from "../src/runner.ts";
import { appDir, creates, makeCtx, saved, tempDir } from "./helpers.ts";

const SUB = "fake-account"; // FakeCloud's workers.dev subdomain, printed by its `wrangler deploy`

async function ready(subdomain?: string) {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain });
  t.cloud.calls.length = 0;
  return t;
}

const deployedNames = (t: Awaited<ReturnType<typeof ready>>) => t.cloud.calls.filter((a) => a[0] === "deploy").map((a) => JSON.parse(readFileSync(a[2]!, "utf8")).name);
const hosts = (t: Awaited<ReturnType<typeof ready>>) => t.cloud.d1.get("shp-gateway")!.db.prepare("SELECT hostname, app_id, kind FROM app_hosts ORDER BY hostname").all().map((r) => ({ ...r }));

test("setup --workers-dev: no routes, workers_dev on, GATEWAY_HOST from the subdomain read off the deploy output", async () => {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true });
  const config = t.cloud.workers.get("shp-gateway")!.config;
  assert.equal(config.workers_dev, true);
  assert.deepEqual(config.routes, []);
  assert.equal(config.vars.GATEWAY_HOST, `gateway.${SUB}.workers.dev`);
  assert.equal(config.vars.GATEWAY_OLD_HOST, `shp-gateway.${SUB}.workers.dev`);
  assert.deepEqual(t.cloud.workers.get("gateway")!.config.services, [{ binding: "GATEWAY", service: "shp-gateway" }]);
  assert.deepEqual(saved(t.cloud, "placement"), { mode: "workers-dev", workersSubdomain: SUB });
  assert.equal(t.cloud.calls.filter((a) => a[0] === "deploy").length, 4, "one so secrets have a Worker, one to learn the subdomain, one with GATEWAY_HOST, one entry Worker");
  assert.ok(t.cloud.secrets.get("shp-gateway")!.has("BETTER_AUTH_SECRET"), "the gateway needs its Better Auth secret");
  assert.ok(t.logs.some((l) => l.includes(`https://gateway.${SUB}.workers.dev/_gateway/setup?token=`)));

  t.cloud.calls.length = 0;
  await setup(t.ctx, { workersDev: true });
  assert.equal(t.cloud.calls.filter((a) => a[0] === "deploy").length, 2, "the subdomain is remembered: the gateway and its entry Worker");
});

test("--subdomain skips the probe deploy", async () => {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain: "mine" });
  assert.equal(t.cloud.calls.filter((a) => a[0] === "deploy").length, 2, "the gateway and its entry Worker");
  assert.equal(t.cloud.workers.get("shp-gateway")!.config.vars.GATEWAY_HOST, "gateway.mine.workers.dev");
});

test("--workers-dev and --domain are mutually exclusive, and the mode cannot flip silently", async () => {
  const t = makeCtx();
  await assert.rejects(setup(t.ctx, { workersDev: true, domain: "apps.example.com" }), /cannot be used together/);
  assert.deepEqual(t.cloud.calls, []);
  await setup(t.ctx, { workersDev: true });
  await assert.rejects(setup(t.ctx, { domain: "apps.example.com", zone: "example.com" }), /workers-dev mode/);
});

test("install deploys the app, then the gateway, then an entry Worker named <id> that forwards to the gateway", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  assert.deepEqual(deployedNames(t), ["shp-dummy", "shp-gateway", "gateway", "dummy"]);
  assert.equal(t.cloud.workers.get("shp-dummy")!.config.workers_dev, false);
  const entry = t.cloud.workers.get("dummy")!.config;
  assert.equal(entry.workers_dev, true);
  assert.deepEqual(entry.services, [{ binding: "GATEWAY", service: "shp-gateway" }]);
  assert.equal(entry.routes, undefined);
  assert.deepEqual(hosts(t), [{ hostname: `dummy.${SUB}.workers.dev`, app_id: "dummy", kind: "subdomain" }]);
  assert.ok(t.logs.some((l) => l.includes(`Installed dummy: https://dummy.${SUB}.workers.dev`)));
  const source = readFileSync(path.join(t.home, "apps", "dummy", "entry", "entry.js"), "utf8");
  assert.match(source, /env\.GATEWAY\.fetch\(request\)/, "the request is passed on as it came in");

  await install(t.ctx, appDir()); // converges
  assert.deepEqual(hosts(t).length, 1);
});

test("delete removes the entry Worker too, and repeating is harmless", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  remove(t.ctx, "dummy", {});
  assert.ok(!t.cloud.workers.has("dummy") && !t.cloud.workers.has("shp-dummy"));
  assert.deepEqual(hosts(t), []);
  remove(t.ctx, "dummy", {});
});

test("an app id starting with shp- is refused (its entry Worker would collide with shp's own)", async () => {
  const t = await ready();
  await assert.rejects(install(t.ctx, appDir("shp-gateway")), /cannot start with "shp-"/);
  assert.deepEqual(t.cloud.writes, []);
});

test("a Worker named gateway that shp did not create is never replaced", async () => {
  const t = await ready();
  const db = t.cloud.d1.get("shp-gateway")!.db;
  db.exec("DELETE FROM settings WHERE key = 'gateway_entry'"); // an install from before the gateway had an entry Worker
  t.cloud.workers.set("gateway", { config: { name: "gateway", main: "theirs.js" } });
  await assert.rejects(setup(t.ctx, { workersDev: true }), /already has a Worker named "gateway"/);
  assert.equal(t.cloud.workers.get("gateway")!.config.main, "theirs.js");
  assert.ok(!t.cloud.calls.some((a) => a[0] === "deploy"));

  t.cloud.workers.delete("gateway");
  await setup(t.ctx, { workersDev: true });
  assert.equal(t.cloud.workers.get("gateway")!.config.main, "entry.js");
});

test("the id gateway is the gateway's own: it cannot be installed or deleted as an app", async () => {
  const t = await ready();
  await assert.rejects(install(t.ctx, appDir("gateway")), /reserved app id/);
  assert.throws(() => remove(t.ctx, "gateway", {}), /reserved app id/);
  assert.ok(t.cloud.workers.has("gateway"));
});

test("custom domains still work, workers.dev hostnames are refused for them", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  assert.deepEqual(t.cloud.workers.get("shp-gateway")!.config.routes, [{ pattern: "hana.example", custom_domain: true }]);
  await assert.rejects(() => domainAdd(t.ctx, "dummy", `x.${SUB}.workers.dev`), /workers\.dev/);
});

test("an app with a custom domain leaves workers.dev, also after another install, and returns when the last domain goes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  const onWorkersDev = { hostname: `dummy.${SUB}.workers.dev`, app_id: "dummy", kind: "subdomain" };
  const custom = (hostname: string) => ({ hostname, app_id: "dummy", kind: "custom" });

  await domainAdd(t.ctx, "dummy", "a.example");
  await domainAdd(t.ctx, "dummy", "b.example");
  assert.ok(!t.cloud.workers.has("dummy"));
  assert.deepEqual(hosts(t), [custom("a.example"), custom("b.example")]);

  t.logs.length = 0;
  await install(t.ctx, appDir());
  assert.ok(!t.cloud.workers.has("dummy"));
  assert.deepEqual(hosts(t), [custom("a.example"), custom("b.example")]);
  assert.ok(t.logs.some((l) => l.includes("Installed dummy: https://a.example")));

  domainRemove(t.ctx, "a.example");
  assert.ok(!t.cloud.workers.has("dummy"));
  domainRemove(t.ctx, "b.example");
  assert.ok(t.cloud.workers.has("dummy"));
  assert.deepEqual(hosts(t), [onWorkersDev]);
});

test("an app that got its domain from an older version leaves workers.dev on the next install", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  t.cloud.d1.get("shp-gateway")!.db.exec("INSERT INTO app_hosts (hostname, app_id, kind) VALUES ('hana.example', 'dummy', 'custom')");
  await install(t.ctx, appDir());
  assert.ok(!t.cloud.workers.has("dummy"));
  assert.deepEqual(hosts(t), [{ hostname: "hana.example", app_id: "dummy", kind: "custom" }]);
});

test("a Worker made under the app's name after it left workers.dev is not touched", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  t.cloud.workers.set("dummy", { config: { name: "dummy", main: "theirs.js" } });
  await install(t.ctx, appDir());
  remove(t.ctx, "dummy", {});
  assert.equal(t.cloud.workers.get("dummy")!.config.main, "theirs.js");
});

test("the gateway with a custom domain leaves workers.dev, also after setup, and returns when the domain goes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await assert.rejects(domainAdd({ ...t.ctx, findDomainConflict: async () => ({ kind: "dns" }) }, "gateway", "gateway.example"), /already has a DNS record/);
  assert.ok(t.cloud.workers.has("gateway"));

  const own = () => {
    const { workers_dev, routes, vars } = t.cloud.workers.get("shp-gateway")!.config;
    return { workers_dev, routes, vars };
  };
  const moved = { workers_dev: false, routes: [{ pattern: "gateway.example", custom_domain: true }], vars: { GATEWAY_HOST: "gateway.example" } };
  await domainAdd(t.ctx, "gateway", "gateway.example");
  assert.deepEqual(own(), moved);
  assert.ok(!t.cloud.workers.has("gateway"));

  t.logs.length = 0;
  await setup(t.ctx, { workersDev: true, newToken: true });
  assert.deepEqual(own(), moved);
  assert.ok(!t.cloud.workers.has("gateway"));
  assert.ok(t.logs.some((l) => l.includes("https://gateway.example/_gateway/setup?token=")));

  t.logs.length = 0;
  domainList(t.ctx);
  assert.deepEqual(t.logs, ["gateway.example\tgateway"]);
  await assert.rejects(domainAdd(t.ctx, "dummy", "gateway.example"), /already belongs to the gateway/);

  domainRemove(t.ctx, "gateway.example");
  assert.equal(own().workers_dev, true);
  assert.deepEqual(own().routes, []);
  assert.equal(own().vars.GATEWAY_HOST, `gateway.${SUB}.workers.dev`);
  assert.ok(t.cloud.workers.has("gateway"));
});

test("the gateway cannot take a hostname an app has", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  await assert.rejects(domainAdd(t.ctx, "gateway", "hana.example"), /already belongs to app "dummy"/);
});

test("the generated entry and gateway configs pass `wrangler deploy --dry-run`", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  for (const config of [path.join(t.home, "apps", "dummy", "entry", "wrangler.json"), path.join(t.home, "gateway", "wrangler.json"), path.join(t.home, "gateway", "entry", "wrangler.json")]) {
    const res = wranglerRunner().wrangler(["deploy", "--dry-run", "--outdir", path.join(tempDir(), "out"), "-c", config]);
    assert.ok(res.ok, res.out);
  }
});

// ---------------------------------------------------------------- adopting existing resources

test("--use-d1/--use-r2 bind existing resources: nothing is created, the choice sticks, purge keeps them", async () => {
  const t = await ready();
  t.cloud.wrangler(["d1", "create", "old-db"]);
  t.cloud.wrangler(["r2", "bucket", "create", "old-files"]);
  t.cloud.wrangler(["kv", "namespace", "create", "shp-dummy--cache"]);
  t.cloud.calls.length = 0;

  await install(t.ctx, appDir(), { adopt: { d1: { DB: "old-db" }, r2: { FILES: "old-files" } } });
  assert.deepEqual(creates(t.cloud).map((a) => a.slice(0, 3).join(" ")), []);
  const cfg = t.cloud.workers.get("shp-dummy")!.config;
  assert.deepEqual(cfg.d1_databases.map((d: any) => d.database_name), ["old-db"]);
  assert.deepEqual(cfg.r2_buckets, [{ binding: "FILES", bucket_name: "old-files" }]);
  assert.ok(!t.cloud.d1.has("shp-dummy--db") && !t.cloud.r2.has("shp-dummy--files"));

  await install(t.ctx, appDir()); // no flags: the recorded adoption is used again
  assert.ok(!t.cloud.d1.has("shp-dummy--db") && !t.cloud.r2.has("shp-dummy--files"));

  remove(t.ctx, "dummy", { purge: true });
  assert.ok(t.cloud.d1.has("old-db") && t.cloud.r2.has("old-files"), "adopted resources survive --purge");
  assert.ok(!t.cloud.kv.has("shp-dummy--cache"), "shp's own resource is purged");
  assert.ok(t.logs.some((l) => l.includes("Kept D1 old-db: adopted")));
  assert.ok(t.logs.some((l) => l.includes("Kept R2 old-files: adopted")));
});

test("adopting something that does not exist, or a binding the app lacks, changes nothing", async () => {
  const t = await ready();
  await assert.rejects(install(t.ctx, appDir(), { adopt: { d1: { DB: "missing" } } }), /does not exist/);
  assert.deepEqual(creates(t.cloud), []);
  assert.deepEqual(t.cloud.workers.has("shp-dummy"), false);
  await assert.rejects(install(t.ctx, appDir(), { adopt: { d1: { NOPE: "x" } } }), /declares no D1 binding NOPE/);
});

test("the first setup deploys the gateway before putting its secrets", async () => {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain: "mine" });
  const firstDeploy = t.cloud.calls.findIndex((a) => a[0] === "deploy");
  const firstPut = t.cloud.calls.findIndex((a) => a[0] === "secret" && a[1] === "put");
  assert.ok(firstDeploy >= 0 && firstDeploy < firstPut);
});

const onWorkersDev = { hostname: `dummy.${SUB}.workers.dev`, app_id: "dummy", kind: "subdomain" };
const customHost = (hostname: string) => ({ hostname, app_id: "dummy", kind: "custom" });

test("an app with only public-only domains stays on workers.dev, also after another install", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "s.example", { public: true });
  assert.ok(t.cloud.workers.has("dummy"));
  assert.deepEqual(hosts(t), [onWorkersDev, customHost("s.example")]);

  t.logs.length = 0;
  await install(t.ctx, appDir());
  assert.ok(t.cloud.workers.has("dummy"));
  assert.ok(t.logs.some((l) => l.includes(`Installed dummy: https://dummy.${SUB}.workers.dev`)));
});

test("workers.dev follows the last domain that is not public only", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "s.example", { public: true });
  await domainAdd(t.ctx, "dummy", "a.example");
  assert.ok(!t.cloud.workers.has("dummy"));

  await domainAdd(t.ctx, "dummy", "a.example", { public: true });
  assert.ok(t.cloud.workers.has("dummy"), "turned public, it is no longer a main host");
  assert.deepEqual(hosts(t), [customHost("a.example"), onWorkersDev, customHost("s.example")]);

  await domainAdd(t.ctx, "dummy", "a.example");
  assert.ok(!t.cloud.workers.has("dummy"));
  domainRemove(t.ctx, "a.example");
  assert.ok(t.cloud.workers.has("dummy"), "only the public-only domain is left");
  assert.deepEqual(hosts(t), [onWorkersDev, customHost("s.example")]);

  await domainAdd(t.ctx, "dummy", "a.example");
  domainRemove(t.ctx, "s.example");
  assert.ok(!t.cloud.workers.has("dummy"), "a main domain is still there");
  assert.deepEqual(hosts(t), [customHost("a.example")]);
});
