import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { install, setup } from "../src/commands.ts";
import { fromDir } from "../src/source.ts";
import { makeCtx, tempDir } from "./helpers.ts";

const here = path.dirname(new URL(import.meta.url).pathname);

test("a React Router build (build/server + build/client) is packaged as worker/ and worker/client/", async () => {
  const dir = path.join(tempDir(), "web");
  mkdirSync(path.join(dir, "build", "server", "assets"), { recursive: true });
  mkdirSync(path.join(dir, "build", "server", ".vite"), { recursive: true });
  mkdirSync(path.join(dir, "build", "client"), { recursive: true });
  writeFileSync(path.join(dir, "manifest.json"), readFileSync(path.join(here, "fixtures", "stagekit-app", "manifest.json")));
  writeFileSync(path.join(dir, "build", "server", "index.js"), "export default {}");
  writeFileSync(path.join(dir, "build", "server", "assets", "x.js"), "x");
  writeFileSync(path.join(dir, "build", "server", ".vite", "manifest.json"), "{}");
  writeFileSync(path.join(dir, "build", "client", "favicon.ico"), "ico");
  writeFileSync(path.join(dir, "build", "server", "wrangler.json"), JSON.stringify({ configPath: "/abs/wrangler.jsonc", userConfigPath: "/abs", topLevelName: "stagekit", name: "stagekit", main: "index.js", assets: { directory: "../client" } }));
  const source = await fromDir(dir);
  assert.deepEqual([...source.files.keys()].sort(), ["worker/assets/x.js", "worker/client/favicon.ico", "worker/index.js", "worker/wrangler.json"]);
  const config = JSON.parse(source.files.get("worker/wrangler.json")!.toString());
  assert.equal(config.assets.directory, "./client");
  assert.equal(config.configPath, undefined);

  const t = makeCtx();
  await setup(t.ctx, { workersDev: true });
  await install(t.ctx, dir);
  assert.equal(t.cloud.workers.get("shp-stagekit")!.config.assets.directory, "./client");
  assert.ok(existsSync(path.join(t.home, "apps", "stagekit", "worker", "client", "favicon.ico")));
});
