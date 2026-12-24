import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyPassword } from "better-auth/crypto";
import { setup } from "../src/commands.ts";
import { generatePassword, resetPassword } from "../src/reset-password.ts";
import { makeCtx } from "./helpers.ts";

async function withOperator() {
  const t = makeCtx();
  await setup(t.ctx, { workersDev: true, subdomain: "sub" });
  const db = t.cloud.d1.get("shp-gateway")!.db;
  db.exec(`
    INSERT INTO users (id, name, email, email_verified) VALUES ('u1', 'Owner', 'owner@example.com', 1);
    INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES ('a1', 'u1', 'credential', 'u1', 'old-hash');
    INSERT INTO session (id, expires_at, token, user_id) VALUES ('s1', 9999999999999, 'tok', 'u1');
  `);
  return { t, db };
}

test("the new password logs in (Better Auth's own hash) and the operator's sessions end", async () => {
  const { t, db } = await withOperator();
  await resetPassword(t.ctx, " Owner@Example.com ", "brand-new-pass-1");
  const { password } = db.prepare("SELECT password FROM account WHERE id = 'a1'").get() as { password: string };
  assert.ok(await verifyPassword({ hash: password, password: "brand-new-pass-1" }));
  assert.equal(db.prepare("SELECT count(*) AS n FROM session WHERE user_id = 'u1'").get()!.n, 0);
  assert.ok(t.logs.some((l) => l.includes("brand-new-pass-1")));
});

test("an unknown email changes nothing", async () => {
  const { t, db } = await withOperator();
  await assert.rejects(resetPassword(t.ctx, "nobody@example.com"), /No operator/);
  assert.equal((db.prepare("SELECT password FROM account WHERE id = 'a1'").get() as { password: string }).password, "old-hash");
});

test("generated passwords are 16 characters from the unambiguous alphabet", () => {
  for (let i = 0; i < 50; i++) assert.match(generatePassword(), /^[A-HJ-NP-Za-km-z2-9]{16}$/);
});
