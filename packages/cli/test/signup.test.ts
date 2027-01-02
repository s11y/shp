import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { install, setup } from "../src/commands.ts";
import { signupDisable, signupEnable } from "../src/signup.ts";
import { appDir, makeCtx } from "./helpers.ts";

const OPTIONS = { termsUrl: "https://example.com/terms", privacyUrl: "https://example.com/privacy", termsVersion: "v1" };

async function withApp(manifest: Record<string, unknown> = { spaces: true, access: "members", admin: "/admin" }, secrets = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain: "sub" });
  const dir = appDir();
  const file = path.join(dir, "manifest.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ...manifest }));
  await install(t.ctx, dir);
  for (const name of secrets) t.cloud.secrets.get("shp-gateway")!.set(name, "x");
  const db = t.cloud.d1.get("shp-gateway")!.db;
  const setting = () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'signup'").get() as { value: string } | undefined;
    return row && JSON.parse(row.value);
  };
  return { ...t, setting };
}

test("enable saves what the gateway reads, a second run replaces it, and disable removes it", async () => {
  const t = await withApp();
  signupEnable(t.ctx, "dummy", OPTIONS);
  assert.deepEqual(t.setting(), { appId: "dummy", ...OPTIONS });
  signupEnable(t.ctx, "dummy", { ...OPTIONS, termsVersion: "v2" });
  assert.equal(t.setting().termsVersion, "v2");
  signupDisable(t.ctx);
  signupDisable(t.ctx);
  assert.equal(t.setting(), undefined);
});

test("an app that does not keep people apart is refused", async () => {
  for (const manifest of [{ access: "members", admin: "/admin" }, { spaces: true, admin: "/admin" }, { spaces: true, access: "members" }]) {
    const t = await withApp(manifest);
    assert.throws(() => signupEnable(t.ctx, "dummy", OPTIONS), /cannot take sign-ups/);
    assert.equal(t.setting(), undefined);
  }
  const t = await withApp();
  assert.throws(() => signupEnable(t.ctx, "other", OPTIONS), /not installed/);
});

test("without the OAuth client it says which secret is missing and the redirect URI", async () => {
  const t = await withApp(undefined, ["GOOGLE_CLIENT_ID"]);
  assert.throws(() => signupEnable(t.ctx, "dummy", OPTIONS), (e: Error) => {
    assert.match(e.message, /has no GOOGLE_CLIENT_SECRET\./);
    assert.ok(e.message.includes("https://gateway.sub.workers.dev/_gateway/api/auth/callback/google"));
    return true;
  });
  assert.equal(t.setting(), undefined);
});

test("the terms, the privacy policy and the version are all required, over https", async () => {
  const t = await withApp();
  for (const [bad, message] of [
    [{ termsUrl: undefined }, /--terms-url/],
    [{ termsUrl: "http://example.com/terms" }, /--terms-url/],
    [{ privacyUrl: "javascript:alert(1)" }, /--privacy-url/],
    [{ termsVersion: " " }, /--terms-version/],
  ] as const) assert.throws(() => signupEnable(t.ctx, "dummy", { ...OPTIONS, ...bad }), message);
  assert.equal(t.setting(), undefined);
});
