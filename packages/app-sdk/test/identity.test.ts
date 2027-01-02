import { beforeAll, describe, expect, it } from "vitest";
import { type AppId, IDENTITY_HEADER, generateKeyPair, parseManifest, signIdentity, verifyIdentity } from "../src/index.ts";

const app = parseManifest({ id: "stagekit", name: "S", resources: {}, protected: [] }).id;
const other = parseManifest({ id: "other-app", name: "O", resources: {}, protected: [] }).id;
const claims = { sub: "u1", email: "a@example.com", name: "Alice", role: "admin" as const, aud: app as AppId };
const NOW = 1_800_000_000;

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let stranger: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair();
  stranger = await generateKeyPair();
});

const verify = (token: string, over: Partial<Parameters<typeof verifyIdentity>[1]> = {}) =>
  verifyIdentity(token, { publicKeys: [keys.publicKey], audience: app, now: NOW, ...over });

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// A token as a gateway of another version might sign it.
async function signRaw(payload: unknown) {
  const input = `${b64({ alg: "EdDSA", typ: "JWT" })}.${b64(payload)}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, { name: "Ed25519" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(input)));
  return `${input}.${btoa(String.fromCharCode(...signature)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

describe("identity token", () => {
  it("accepts a valid token and returns the claims", async () => {
    const r = await verify(await signIdentity(keys.privateKey, claims, NOW));
    expect(r).toMatchObject({ ok: true, identity: { sub: "u1", role: "admin", aud: app, iss: "shp-gateway", exp: NOW + 60 } });
  });

  it("carries the space, and is shared when the gateway names none", async () => {
    const spaceOf = async (token: string) => {
      const r = await verify(token);
      return r.ok ? r.identity.space : r.reason;
    };
    expect(await spaceOf(await signIdentity(keys.privateKey, { ...claims, space: "own" }, NOW))).toBe("own");
    expect(await spaceOf(await signIdentity(keys.privateKey, claims, NOW))).toBe("shared");
    expect(await spaceOf(await signRaw({ ...claims, iss: "shp-gateway", iat: NOW, exp: NOW + 60 }))).toBe("shared");
  });

  it.each(["other", "", null, 1])("rejects the unknown space %j instead of taking it for shared", async (space) => {
    expect(await verify(await signRaw({ ...claims, space, iss: "shp-gateway", iat: NOW, exp: NOW + 60 }))).toEqual({ ok: false, reason: "malformed" });
  });

  it("reads the token from a Request header", async () => {
    const token = await signIdentity(keys.privateKey, claims, NOW);
    const req = new Request("https://x.test/admin", { headers: { [IDENTITY_HEADER]: token } });
    expect((await verifyIdentity(req, { publicKeys: [keys.publicKey], audience: app, now: NOW })).ok).toBe(true);
  });

  it("reports a missing header", async () => {
    const r = await verifyIdentity(new Request("https://x.test"), { publicKeys: [keys.publicKey], audience: app });
    expect(r).toEqual({ ok: false, reason: "missing" });
  });

  it("rejects garbage as malformed", async () => {
    expect(await verify("nope")).toEqual({ ok: false, reason: "malformed" });
    expect(await verify("a.b.c")).toEqual({ ok: false, reason: "malformed" });
  });

  it("rejects expired tokens but tolerates 5s of skew", async () => {
    const token = await signIdentity(keys.privateKey, claims, NOW);
    expect(await verify(token, { now: NOW + 66 })).toEqual({ ok: false, reason: "expired" });
    expect((await verify(token, { now: NOW + 65 })).ok).toBe(true);
  });

  it("rejects tokens issued in the future beyond skew", async () => {
    const token = await signIdentity(keys.privateKey, claims, NOW);
    expect(await verify(token, { now: NOW - 6 })).toEqual({ ok: false, reason: "not_yet_valid" });
  });

  it("rejects a token for another audience", async () => {
    const token = await signIdentity(keys.privateKey, { ...claims, aud: other }, NOW);
    expect(await verify(token)).toEqual({ ok: false, reason: "wrong_audience" });
  });

  it("rejects a tampered payload", async () => {
    const [h, p, s] = (await signIdentity(keys.privateKey, claims, NOW)).split(".") as [string, string, string];
    const forged = b64({ ...JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))), role: "owner" });
    expect(await verify(`${h}.${forged}.${s}`)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a tampered signature", async () => {
    const [h, p, s] = (await signIdentity(keys.privateKey, claims, NOW)).split(".") as [string, string, string];
    const bad = (s[0] === "A" ? "B" : "A") + s.slice(1);
    expect(await verify(`${h}.${p}.${bad}`)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a token signed by another key", async () => {
    const token = await signIdentity(stranger.privateKey, claims, NOW);
    expect(await verify(token)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("accepts either key during rotation", async () => {
    const token = await signIdentity(stranger.privateKey, claims, NOW);
    expect((await verify(token, { publicKeys: [keys.publicKey, stranger.publicKey] })).ok).toBe(true);
    const old = await signIdentity(keys.privateKey, claims, NOW);
    expect((await verify(old, { publicKeys: [keys.publicKey, stranger.publicKey] })).ok).toBe(true);
  });

  it("verify costs under 1ms per call", async () => {
    const token = await signIdentity(keys.privateKey, claims, NOW);
    await verify(token);
    // workerd's clock only has 1ms resolution, so time the whole batch rather than single calls.
    const N = 1000;
    const t = performance.now();
    for (let i = 0; i < N; i++) await verify(token);
    const perCall = (performance.now() - t) / N;
    console.log(`verifyIdentity: ${perCall.toFixed(4)}ms per call (mean of ${N})`);
    expect(perCall).toBeLessThan(1);
  });
});
