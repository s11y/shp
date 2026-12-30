import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { domainAdd, domainList, domainRemove, install, release, remove, setup } from "../src/commands.ts";
import type { FakeCloud } from "../src/fake-cloud.ts";
import { wranglerRunner } from "../src/runner.ts";
import { releaseDownloadUrl } from "../src/source.ts";
import { appDir, creates, makeCtx, rawTarGz, saved, tempDir } from "./helpers.ts";

const DOMAIN = "apps.example.com";

async function ready() {
  const t = makeCtx();
  await setup(t.ctx, { domain: DOMAIN, zone: "example.com" });
  t.cloud.calls.length = 0;
  return t;
}

const registryOf = (t: { cloud: FakeCloud }) => {
  const db = t.cloud.d1.get("shp-gateway")!.db;
  return {
    apps: db.prepare("SELECT id, worker_name, version FROM apps ORDER BY id").all().map((r) => ({ ...r })),
    hosts: db.prepare("SELECT hostname, app_id, kind FROM app_hosts ORDER BY hostname").all().map((r) => ({ ...r })),
  };
};
const registry = registryOf;
const gatewayServices = (t: Awaited<ReturnType<typeof ready>>) => t.cloud.workers.get("shp-gateway")!.config.services;

test("setup names the wildcard DNS record relative to the zone", async () => {
  for (const [domain, name] of [["example.com", "*"], ["apps.example.com", "*.apps"], ["a.b.example.com", "*.a.b"]]) {
    const t = makeCtx();
    await setup(t.ctx, { domain, zone: "example.com" });
    const line = t.logs.find((l) => l.includes("DNS:"));
    assert.equal(/AAAA\s+(\S+)\s+100::/.exec(line ?? "")?.[1], name);
  }
});

test("install twice creates each resource once and converges to the same state", async () => {
  const t = await ready();
  const dir = appDir();
  await install(t.ctx, dir);
  assert.deepEqual(creates(t.cloud).map((a) => a.slice(0, 4).join(" ")), ["d1 create shp-dummy--db", "r2 bucket create shp-dummy--files", "kv namespace create shp-dummy--cache"]);
  const first = { reg: registry(t), d1: [...t.cloud.d1.keys()], worker: t.cloud.workers.get("shp-dummy")!.config };

  t.cloud.calls.length = 0;
  await install(t.ctx, dir);
  assert.deepEqual(creates(t.cloud), []);
  assert.deepEqual({ reg: registry(t), d1: [...t.cloud.d1.keys()], worker: t.cloud.workers.get("shp-dummy")!.config }, first);
  assert.deepEqual(first.reg.hosts, [{ hostname: `dummy.${DOMAIN}`, app_id: "dummy", kind: "subdomain" }]);
  assert.equal(first.reg.apps[0]?.version, "1.2.3");
});

test("the app is deployed with its bindings and the identity public keys; the app's D1 migration ran", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  const cfg = t.cloud.workers.get("shp-dummy")!.config;
  assert.equal(cfg.workers_dev, false);
  assert.equal(cfg.vars.GREETING, "hi");
  assert.equal(JSON.parse(cfg.vars.SHP_IDENTITY_PUBLIC_KEYS).length, 1);
  assert.deepEqual(cfg.r2_buckets, [{ binding: "FILES", bucket_name: "shp-dummy--files" }]);
  const rows = t.cloud.d1.get("shp-dummy--db")!.db.prepare("SELECT name FROM sqlite_master WHERE name = 'notes'").all();
  assert.equal(rows.length, 1);
  assert.ok(t.logs.some((l) => l.includes("wrangler secret put API_KEY")), "tells the operator about the app's own secrets");
});

test("installing an app migrates the gateway's D1 before deploying the gateway", async () => {
  const t = await ready();
  t.cloud.calls.length = 0;
  await install(t.ctx, appDir());
  const migrated = t.cloud.calls.findIndex((a) => a.slice(0, 4).join(" ") === "d1 migrations apply shp-gateway");
  const deployed = t.cloud.calls.findLastIndex((a) => a[0] === "deploy");
  assert.ok(migrated !== -1 && migrated < deployed, JSON.stringify(t.cloud.calls));
});

test("an invalid manifest stops before anything is created or even asked of Cloudflare", async () => {
  const t = await ready();
  const bad = rawTarGz([
    { name: "manifest.json", data: JSON.stringify({ id: "Bad_ID", name: "x", resources: {}, protected: [] }) },
    { name: "worker/wrangler.json", data: "{}" },
  ]);
  const file = path.join(tempDir(), "shp-app.tar.gz");
  writeFileSync(file, bad);
  await assert.rejects(install(t.ctx, file));
  assert.deepEqual(t.cloud.calls, []);
});

test("archive entries that escape the target directory are rejected", async () => {
  for (const name of ["../x", "worker/../../x", "/etc/x", "worker/..\\x"]) {
    const t = await ready();
    const file = path.join(tempDir(), "shp-app.tar.gz");
    writeFileSync(file, rawTarGz([{ name: "manifest.json", data: "{}" }, { name, data: "evil" }]));
    await assert.rejects(install(t.ctx, file), /path/i, name);
    assert.deepEqual(t.cloud.calls, [], name);
  }
});

test("symlink and hardlink entries are rejected", async () => {
  for (const type of ["2", "1"]) {
    const t = await ready();
    const file = path.join(tempDir(), "shp-app.tar.gz");
    writeFileSync(file, rawTarGz([{ name: "worker/link", type }]));
    await assert.rejects(install(t.ctx, file), /not a regular file/);
    assert.deepEqual(t.cloud.calls, []);
  }
});

test("a symlink inside an app directory is rejected", async () => {
  const t = await ready();
  const dir = appDir();
  symlinkSync("/etc/hosts", path.join(dir, "worker", "leak"));
  await assert.rejects(install(t.ctx, dir), /Symlink/);
  assert.deepEqual(t.cloud.calls, []);
});

test("entries outside manifest.json, worker/ and migrations/ are rejected", async () => {
  const t = await ready();
  const file = path.join(tempDir(), "shp-app.tar.gz");
  writeFileSync(file, rawTarGz([{ name: "manifest.json", data: "{}" }, { name: "evil.sh", data: "x" }]));
  await assert.rejects(install(t.ctx, file), /Unexpected entry/);
});

test("the gateway's service bindings are exactly the installed apps, and follow delete", async () => {
  const t = await ready();
  await install(t.ctx, appDir("dummy"));
  await install(t.ctx, appDir("other-app"));
  assert.deepEqual(gatewayServices(t), [
    { binding: "APP_DUMMY", service: "shp-dummy" },
    { binding: "APP_OTHER_APP", service: "shp-other-app" },
  ]);
  const generated = JSON.parse(readFileSync(path.join(t.home, "gateway", "wrangler.json"), "utf8"));
  assert.deepEqual(generated.services, gatewayServices(t));
  assert.deepEqual(generated.routes, [{ pattern: `*.${DOMAIN}/*`, zone_name: "example.com" }]);
  assert.equal(generated.vars.GATEWAY_HOST, `gateway.${DOMAIN}`);

  remove(t.ctx, "dummy", {});
  assert.deepEqual(gatewayServices(t), [{ binding: "APP_OTHER_APP", service: "shp-other-app" }]);
  assert.deepEqual(registry(t).apps.map((a) => a.id), ["other-app"]);
});

test("delete keeps D1/R2/KV; --purge deletes only that app's resources", async () => {
  const t = await ready();
  await install(t.ctx, appDir("dummy"));
  await install(t.ctx, appDir("other-app"));

  remove(t.ctx, "dummy", {});
  assert.ok(!t.cloud.workers.has("shp-dummy"));
  assert.ok(t.cloud.d1.has("shp-dummy--db") && t.cloud.r2.has("shp-dummy--files") && t.cloud.kv.has("shp-dummy--cache"));

  remove(t.ctx, "dummy", { purge: true }); // re-running after a plain delete still converges
  assert.ok(!t.cloud.d1.has("shp-dummy--db") && !t.cloud.r2.has("shp-dummy--files") && !t.cloud.kv.has("shp-dummy--cache"));
  assert.ok(t.cloud.d1.has("shp-other-app--db") && t.cloud.r2.has("shp-other-app--files"), "other app's data untouched");
  assert.ok(t.cloud.d1.has("shp-gateway"));
  assert.ok(!existsSync(path.join(t.home, "apps", "dummy")));
});

test("the app Worker is deployed before the gateway binds it", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  const deploys = t.cloud.calls.filter((a) => a[0] === "deploy").map((a) => JSON.parse(readFileSync(a[2]!, "utf8")).name);
  assert.deepEqual(deploys, ["shp-dummy", "shp-gateway"]);
});

test("setup twice keeps the key and token; --rotate-key replaces the key and redeploys apps with both public keys", async () => {
  const t = makeCtx();
  await setup(t.ctx, { domain: DOMAIN, zone: "example.com" });
  const firstKeys = saved(t.cloud, "public_keys");
  await install(t.ctx, appDir());
  const privateKey = t.cloud.secrets.get("shp-gateway")!.get("IDENTITY_PRIVATE_KEY");
  const d1Before = t.cloud.d1.get("shp-gateway")!.uuid;

  t.cloud.calls.length = 0;
  await setup(t.ctx, { domain: DOMAIN, zone: "example.com" });
  assert.deepEqual(creates(t.cloud), []);
  assert.equal(t.cloud.secrets.get("shp-gateway")!.get("IDENTITY_PRIVATE_KEY"), privateKey);
  assert.equal(t.cloud.d1.get("shp-gateway")!.uuid, d1Before);
  assert.deepEqual(saved(t.cloud, "public_keys"), firstKeys);
  assert.equal(gatewayServices(t).length, 1, "re-running setup keeps the installed apps' bindings");
  assert.equal(t.logs.filter((l) => l.includes("setup?token=")).length, 1, "the setup URL is only printed when the token was just set");

  await setup(t.ctx, { domain: DOMAIN, zone: "example.com", rotateKey: true });
  assert.notEqual(t.cloud.secrets.get("shp-gateway")!.get("IDENTITY_PRIVATE_KEY"), privateKey);
  const keys = saved(t.cloud, "public_keys");
  assert.equal(keys.length, 2);
  assert.deepEqual(keys[1], firstKeys[0]);
  assert.deepEqual(JSON.parse(t.cloud.workers.get("shp-dummy")!.config.vars.SHP_IDENTITY_PUBLIC_KEYS), keys);
});

test("setup refuses a zone that does not contain the domain", async () => {
  const t = makeCtx();
  await assert.rejects(setup(t.ctx, { domain: "apps.example.com", zone: "other.com" }), /not inside zone/);
  assert.deepEqual(t.cloud.calls, []);
});

test("before setup, commands say to run setup and write nothing, with or without a gateway D1", async () => {
  const t = makeCtx();
  await assert.rejects(install(t.ctx, appDir()), /shp setup/);
  assert.throws(() => domainList(t.ctx), /shp setup/);
  assert.deepEqual(t.cloud.writes, []);

  // A gateway D1 from before the settings tables existed.
  t.cloud.wrangler(["d1", "create", "shp-gateway"]);
  t.cloud.calls.length = 0;
  await assert.rejects(install(t.ctx, appDir()), /shp setup/);
  assert.deepEqual(t.cloud.writes, []);
});

test("release is reproducible and installable, and the manifest may be shp.app.ts", async () => {
  const dir = appDir();
  const t = await ready();
  const a = await release(t.ctx, dir, {});
  const bytes = readFileSync(a);
  await release(t.ctx, dir, { out: path.join(tempDir(), "again.tar.gz") }).then((b) => assert.deepEqual(readFileSync(b), bytes));
  await install(t.ctx, a);
  assert.deepEqual(registry(t).apps, [{ id: "dummy", worker_name: "shp-dummy", version: "1.2.3" }]);

  const ts = appDir();
  writeFileSync(path.join(ts, "shp.app.ts"), 'export default { id: "from-ts", name: "T", resources: {}, protected: [] };\n');
  const out = await release(t.ctx, ts, { version: "9.9.9" });
  await install(t.ctx, out);
  assert.ok(registry(t).apps.some((r) => r.id === "from-ts" && r.version === "9.9.9"));
});

test("release URLs map to the attached package and the tag becomes the version", async () => {
  assert.deepEqual(releaseDownloadUrl("https://github.com/o/r/releases/tag/v1.0.0"), { url: "https://github.com/o/r/releases/download/v1.0.0/shp-app.tar.gz", tag: "v1.0.0" });
  assert.equal(releaseDownloadUrl("https://github.com/o/r/releases/latest").url, "https://github.com/o/r/releases/latest/download/shp-app.tar.gz");

  const dir = appDir();
  rmSync(path.join(dir, "package.json"));
  const t = await ready();
  const tarball = readFileSync(await release(t.ctx, dir, { out: path.join(tempDir(), "x.tar.gz") }));
  const requested: string[] = [];
  const t2 = makeCtx(async (url) => (requested.push(String(url)), new Response(tarball)));
  await setup(t2.ctx, { domain: DOMAIN, zone: "example.com" });
  await install(t2.ctx, "https://github.com/o/r/releases/tag/v2.0.0");
  assert.deepEqual(requested, ["https://github.com/o/r/releases/download/v2.0.0/shp-app.tar.gz"]);
  assert.equal(registryOf(t2).apps[0]?.version, "v2.0.0");
});

test("a gzip that is not a tar fails cleanly", async () => {
  const t = await ready();
  const file = path.join(tempDir(), "shp-app.tar.gz");
  writeFileSync(file, gzipSync(Buffer.from("not a tar at all, just text".repeat(50))));
  await assert.rejects(install(t.ctx, file));
  assert.deepEqual(t.cloud.calls, []);
});

// ---------------------------------------------------------------- custom domains

const customRoutes = (t: Awaited<ReturnType<typeof ready>>) => (t.cloud.workers.get("shp-gateway")!.config.routes as any[]).filter((r) => r.custom_domain);
const hostRows = (t: Awaited<ReturnType<typeof ready>>) => registry(t).hosts.filter((h) => h.kind === "custom");

test("domain add twice converges to one row and one route", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  await domainAdd(t.ctx, "dummy", "hana.example");
  assert.deepEqual(hostRows(t), [{ hostname: "hana.example", app_id: "dummy", kind: "custom" }]);
  assert.deepEqual(customRoutes(t), [{ pattern: "hana.example", custom_domain: true }]);
});

test("a hostname owned by another app is refused with no writes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await install(t.ctx, appDir("other"));
  await domainAdd(t.ctx, "dummy", "hana.example");
  t.cloud.calls.length = 0;
  await assert.rejects(() => domainAdd(t.ctx, "other", "hana.example"), /already belongs to app "dummy"/);
  assert.deepEqual(t.cloud.writes, []);
  assert.deepEqual(hostRows(t), [{ hostname: "hana.example", app_id: "dummy", kind: "custom" }]);
});

test("an unknown app and invalid hostnames are refused with no writes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  t.cloud.calls.length = 0;
  await assert.rejects(() => domainAdd(t.ctx, "nope", "hana.example"), /not installed/);
  for (const bad of ["Hana.example", "https://hana.example", "hana.example/x", "hana.example:8080", "*.hana.example", "localhost", `x.${DOMAIN}`, DOMAIN, `gateway.${DOMAIN}`]) {
    await assert.rejects(() => domainAdd(t.ctx, "dummy", bad), /hostname|lowercase|apps domain/, bad);
  }
  assert.deepEqual(t.cloud.writes, []);
});

test("a deploy that fails (zone not on the account) leaves no registry row", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  const real = t.cloud.wrangler.bind(t.cloud);
  t.cloud.wrangler = (args, opts) => (args[0] === "deploy" ? { ok: false, out: "zone not found" } : real(args, opts));
  await assert.rejects(() => domainAdd(t.ctx, "dummy", "hana.example"), /zone not found/);
  assert.deepEqual(hostRows(t), []);
});

test("a hostname that something else uses is refused before anything is written", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  for (const [conflict, message] of [[{ kind: "dns" }, /already has a DNS record/], [{ kind: "worker", service: "blog" }, /Worker "blog"/]] as const) {
    t.cloud.calls.length = 0;
    await assert.rejects(domainAdd({ ...t.ctx, findDomainConflict: async () => conflict }, "dummy", "hana.example"), message);
    assert.deepEqual(t.cloud.writes, []);
    assert.deepEqual(hostRows(t), []);
  }
});

test("domain remove drops the row and the route, and redeploys; repeating is harmless", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  t.cloud.calls.length = 0;
  domainRemove(t.ctx, "hana.example");
  assert.deepEqual(hostRows(t), []);
  assert.deepEqual(customRoutes(t), []);
  assert.equal(t.cloud.calls.filter((a) => a[0] === "deploy").length, 1);
  domainRemove(t.ctx, "hana.example");
  assert.deepEqual(customRoutes(t), []);
  assert.equal(registry(t).hosts.length, 1, "the subdomain row stays");
});

test("delete drops the app's custom domains from the gateway routes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await install(t.ctx, appDir("other"));
  await domainAdd(t.ctx, "dummy", "hana.example");
  await domainAdd(t.ctx, "other", "kept.example");
  remove(t.ctx, "dummy", {});
  assert.deepEqual(hostRows(t), [{ hostname: "kept.example", app_id: "other", kind: "custom" }]);
  assert.deepEqual(customRoutes(t), [{ pattern: "kept.example", custom_domain: true }]);
});

test("install after domain add keeps the custom routes", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  await install(t.ctx, appDir());
  assert.deepEqual(customRoutes(t), [{ pattern: "hana.example", custom_domain: true }]);
});

test("the generated gateway config with custom domains passes `wrangler deploy --dry-run`", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  const config = path.join(t.home, "gateway", "wrangler.json");
  const res = wranglerRunner().wrangler(["deploy", "--dry-run", "--outdir", path.join(tempDir(), "out"), "-c", config]);
  assert.ok(res.ok, res.out);
  assert.ok(JSON.parse(readFileSync(config, "utf8")).routes.some((r: any) => r.pattern === "hana.example" && r.custom_domain));
});

test("domain add --public marks the host, and repeating the command sets or clears the mark", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  const listed = () => {
    t.logs.length = 0;
    domainList(t.ctx);
    return t.logs;
  };
  await domainAdd(t.ctx, "dummy", "s.example", { public: true });
  assert.deepEqual(listed(), ["s.example\tdummy\tpublic"]);
  assert.deepEqual(customRoutes(t), [{ pattern: "s.example", custom_domain: true }]);
  await domainAdd(t.ctx, "dummy", "s.example");
  assert.deepEqual(listed(), ["s.example\tdummy"]);
  await domainAdd(t.ctx, "dummy", "s.example", { public: true });
  assert.deepEqual(listed(), ["s.example\tdummy\tpublic"]);

  t.logs.length = 0;
  await install(t.ctx, appDir());
  assert.ok(t.logs.some((l) => l.includes(`Installed dummy: https://dummy.${DOMAIN}`)), "a public-only host is not where the app is");
});

test("domain add gateway --public is refused before anything happens", async () => {
  const t = await ready();
  t.cloud.calls.length = 0;
  await assert.rejects(domainAdd(t.ctx, "gateway", "s.example", { public: true }), /--public/);
  assert.deepEqual(t.cloud.calls, []);
});

test("domain list and remove work on a gateway D1 without the public_only migration", async () => {
  const t = await ready();
  await install(t.ctx, appDir());
  await domainAdd(t.ctx, "dummy", "hana.example");
  const d1 = t.cloud.d1.get("shp-gateway")!;
  d1.db.exec("ALTER TABLE app_hosts DROP COLUMN public_only");
  for (const file of d1.applied) if (file.startsWith("0005")) d1.applied.delete(file);

  t.logs.length = 0;
  domainList(t.ctx);
  assert.deepEqual(t.logs, ["hana.example\tdummy"]);
  domainRemove(t.ctx, "hana.example");
  assert.deepEqual(customRoutes(t), []);
});
