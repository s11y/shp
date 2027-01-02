import type { AppId } from "./manifest.ts";

export const IDENTITY_HEADER = "x-shp-identity";
/** The host for the app's public pages, set by the gateway when the app has a public-only host. */
export const PUBLIC_HOST_HEADER = "x-shp-public-host";
export const IDENTITY_ISSUER = "shp-gateway";
export const IDENTITY_TTL_SECONDS = 60;
const CLOCK_SKEW_SECONDS = 5;

export type Role = "owner" | "admin" | "member";

/** Whose data the person works on in the app: what the members share, or only their own. */
export const SPACES = ["shared", "own"] as const;
export type Space = (typeof SPACES)[number];

/**
 * Where an app with `spaces` is asked to forget someone: `DELETE` with the identity of that person, whose space is "own".
 * It answers 204 once nothing of theirs is left, also when there was nothing. Keep the path out of `protected`: then
 * a request from a browser comes without an identity, and only the gateway itself can ask.
 */
export const SPACE_PATH = "/_shp/space";

export type IdentityClaims = {
  sub: string;
  email: string;
  name: string;
  role: Role;
  aud: AppId;
  /** Left out, it is "shared". */
  space?: Space;
};

export type Identity = IdentityClaims & { space: Space; iss: typeof IDENTITY_ISSUER; iat: number; exp: number };

export type VerifyFailure =
  | "missing"
  | "malformed"
  | "bad_signature"
  | "expired"
  | "not_yet_valid"
  | "wrong_audience"
  | "wrong_issuer";

export type VerifyResult = { ok: true; identity: Identity } | { ok: false; reason: VerifyFailure };

/** Ed25519 JWK ({ kty: "OKP", crv: "Ed25519", x }). Pass several to support key rotation. */
export type PublicKey = JsonWebKey;
export type PrivateKey = JsonWebKey;

const enc = new TextEncoder();
const dec = new TextDecoder();
const ALG = { name: "Ed25519" } as const;
const HEADER = toBase64Url(enc.encode(JSON.stringify({ alg: "EdDSA", typ: "JWT" })));

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function generateKeyPair(): Promise<{ publicKey: PublicKey; privateKey: PrivateKey }> {
  const pair = (await crypto.subtle.generateKey(ALG, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey,
    privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey,
  };
}

const importedKeys = new Map<string, Promise<CryptoKey>>();

function importPublicKey(jwk: PublicKey): Promise<CryptoKey> {
  const id = `${jwk.crv}:${jwk.x}`;
  let key = importedKeys.get(id);
  if (!key) {
    key = crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x }, ALG, false, ["verify"]);
    importedKeys.set(id, key);
  }
  return key;
}

export async function signIdentity(
  privateKey: PrivateKey,
  claims: IdentityClaims,
  now: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload: Identity = { ...claims, space: claims.space ?? "shared", iss: IDENTITY_ISSUER, iat: now, exp: now + IDENTITY_TTL_SECONDS };
  const signingInput = `${HEADER}.${toBase64Url(enc.encode(JSON.stringify(payload)))}`;
  const key = await crypto.subtle.importKey("jwk", privateKey, ALG, false, ["sign"]);
  const sig = await crypto.subtle.sign(ALG, key, enc.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

function parsePayload(b64: string): Identity | null {
  try {
    const v: unknown = JSON.parse(dec.decode(fromBase64Url(b64)));
    if (typeof v !== "object" || v === null) return null;
    // Gateways from before spaces do not send one.
    const p: Record<string, unknown> = { space: "shared", ...v };
    const ok =
      typeof p.sub === "string" &&
      typeof p.email === "string" &&
      typeof p.name === "string" &&
      (p.role === "owner" || p.role === "admin" || p.role === "member") &&
      (SPACES as readonly unknown[]).includes(p.space) &&
      typeof p.aud === "string" &&
      typeof p.iss === "string" &&
      typeof p.iat === "number" &&
      typeof p.exp === "number";
    return ok ? (p as unknown as Identity) : null;
  } catch {
    return null;
  }
}

export async function verifyIdentity(
  source: Request | string | null | undefined,
  options: { publicKeys: readonly PublicKey[]; audience: AppId; now?: number },
): Promise<VerifyResult> {
  const token = typeof source === "string" || source == null ? source : source.headers.get(IDENTITY_HEADER);
  if (!token) return { ok: false, reason: "missing" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [h, p, s] = parts as [string, string, string];
  if (h !== HEADER) return { ok: false, reason: "malformed" };

  let sig: Uint8Array<ArrayBuffer>;
  try {
    sig = fromBase64Url(s);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const identity = parsePayload(p);
  if (!identity) return { ok: false, reason: "malformed" };

  const data = enc.encode(`${h}.${p}`);
  let valid = false;
  for (const jwk of options.publicKeys) {
    try {
      if (await crypto.subtle.verify(ALG, await importPublicKey(jwk), sig, data)) {
        valid = true;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!valid) return { ok: false, reason: "bad_signature" };

  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (identity.iss !== IDENTITY_ISSUER) return { ok: false, reason: "wrong_issuer" };
  if (identity.aud !== options.audience) return { ok: false, reason: "wrong_audience" };
  if (identity.exp + CLOCK_SKEW_SECONDS < now) return { ok: false, reason: "expired" };
  if (identity.iat - CLOCK_SKEW_SECONDS > now) return { ok: false, reason: "not_yet_valid" };
  return { ok: true, identity };
}
