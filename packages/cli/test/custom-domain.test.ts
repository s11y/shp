import assert from "node:assert/strict";
import { test } from "node:test";
import { domainConflictFinder } from "../src/custom-domain.ts";
import type { Runner } from "../src/runner.ts";

const runner: Runner = {
  wrangler: (args) => ({ ok: true, out: args[0] === "whoami" ? '{"accounts":[{"id":"acc"}]}' : '{"type":"oauth","token":"secret-token"}\n' }),
};

/** Answers the changeset request, then record lookups by id, the way the Cloudflare API does. */
function finder(changeset: object, records: Record<string, object> = {}) {
  const fetchFn = (async (url: string) => {
    const record = records[url.split("/records/")[1] ?? ""];
    return Response.json({ success: true, result: record ?? { added: [], removed: [], updated: [], conflicting: [], ...changeset } });
  }) as typeof fetch;
  return domainConflictFinder(runner, fetchFn);
}

test("a free hostname, and one the gateway already has, are not conflicts", async () => {
  assert.equal(await finder({ added: [{ hostname: "hana.example" }] })("hana.example"), undefined);
  assert.equal(await finder({ updated: [{ id: "1", modified: false }] })("hana.example"), undefined);
  assert.equal(await finder({ updated: [{ id: "1", modified: true }] }, { 1: { service: "shp-gateway" } })("hana.example"), undefined);
});

test("an existing DNS record and another Worker's domain are conflicts", async () => {
  assert.deepEqual(await finder({ conflicting: [{ hostname: "hana.example" }] })("hana.example"), { kind: "dns" });
  assert.deepEqual(await finder({ updated: [{ id: "1", modified: true }] }, { 1: { service: "blog" } })("hana.example"), { kind: "worker", service: "blog" });
});

test("when the check itself fails it throws instead of reporting a free hostname", async () => {
  const refused = (async () => Response.json({ success: false, errors: [{ message: "no such zone" }] }, { status: 400 })) as typeof fetch;
  await assert.rejects(domainConflictFinder(runner, refused)("hana.example"), /no such zone/);
  const html = (async () => new Response("<html>", { status: 502 })) as typeof fetch;
  await assert.rejects(domainConflictFinder(runner, html)("hana.example"), /HTTP 502/);
});

test("unreadable credentials output does not leak into the error", async () => {
  const broken: Runner = { wrangler: (args) => ({ ok: true, out: args[0] === "whoami" ? '{"accounts":[{"id":"acc"}]}' : '{"token":"secret-token" oops}' }) };
  await assert.rejects(domainConflictFinder(broken, fetch)("hana.example"), (e: Error) => !e.message.includes("secret-token"));
});
