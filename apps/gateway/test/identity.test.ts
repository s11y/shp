import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { verifyIdentity, type AppId } from "@shp/app-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { cookieOf, get, login, OWNER, post, resetDb, setupOwner } from "./helpers";
import { issueMember } from "../src/auth/members.ts";
import type { AppRole } from "../src/domain/member.ts";

type Echo = { app: string; headers: Record<string, string>; method: string };
const echoed = async (res: Response) => (await res.json()) as Echo;
const publicKey = () => JSON.parse(env.IDENTITY_PUBLIC_KEY) as JsonWebKey;

let ownerCookie = "";

async function memberCookie(role: "admin" | "member", apps: Record<string, AppRole> = {}) {
  const r = await issueMember(env, "https://a.apps.test", { name: role, email: `${role}-user@example.com`, role, apps });
  return (await login(`${role}-user@example.com`, r.password!))!;
}

beforeEach(async () => {
  await resetDb();
  await setupOwner();
  ownerCookie = (await login(OWNER.email, OWNER.password))!;
});

describe("保護パス", () => {
  it("未ログインの GET は next 付きで /_gateway/login に転送する", async () => {
    const res = await get("/admin/posts?page=2");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/_gateway/login?next=%2Fadmin%2Fposts%3Fpage%3D2");
  });

  it("未ログインの POST は 401 で、アプリには届かない", async () => {
    const res = await post("/admin", { a: "b" });
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
  });

  it("ログインすると、検証できる x-shp-identity がアプリに届く", async () => {
    const res = await get("/admin", ownerCookie);
    expect(res.status).toBe(200);
    const seen = await echoed(res);
    const token = seen.headers["x-shp-identity"]!;
    const ok = await verifyIdentity(token, { publicKeys: [publicKey()], audience: "alpha" as AppId });
    expect(ok).toMatchObject({ ok: true, identity: { email: OWNER.email, role: "owner", aud: "alpha", iss: "shp-gateway" } });
    const wrong = await verifyIdentity(token, { publicKeys: [publicKey()], audience: "beta-site" as AppId });
    expect(wrong).toEqual({ ok: false, reason: "wrong_audience" });
  });

  it("偽の x-shp-identity は上書きされる", async () => {
    const res = await fetch_(ownerCookie, { "x-shp-identity": "forged" });
    const token = (await echoed(res)).headers["x-shp-identity"]!;
    expect(token).not.toBe("forged");
    expect((await verifyIdentity(token, { publicKeys: [publicKey()], audience: "alpha" as AppId })).ok).toBe(true);
  });

  it("admin は access: admins のアプリを開ける", async () => {
    expect((await get("/admin", await memberCookie("admin"))).status).toBe(200);
  });

  it("member は許可されていないアプリで 403", async () => {
    expect((await get("/members/x", await memberCookie("member"), "c.apps.test")).status).toBe(403);
  });

  it("アプリごとの役割がアプリに届く。全体の役割が管理者なら、アプリごとの設定より優先する", async () => {
    const roleIn = async (cookie: string, path: string, host: string, app: string) => {
      const token = (await echoed(await get(path, cookie, host))).headers["x-shp-identity"]!;
      const r = await verifyIdentity(token, { publicKeys: [publicKey()], audience: app as AppId });
      return r.ok && r.identity.role;
    };
    const member = await memberCookie("member", { alpha: "admin", gamma: "member" });
    expect(await roleIn(member, "/admin", "a.apps.test", "alpha")).toBe("admin");
    expect(await roleIn(member, "/members/x", "c.apps.test", "gamma")).toBe("member");
    const admin = await memberCookie("admin", { gamma: "member" });
    expect(await roleIn(admin, "/members/x", "c.apps.test", "gamma")).toBe("admin");
  });

  it("member は access: admins のアプリではメンバーとしては 403、access: members のアプリなら開ける", async () => {
    const cookie = await memberCookie("member", { alpha: "member", gamma: "member" });
    const denied = await get("/admin", cookie);
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe("Forbidden");
    const allowed = await get("/members/x", cookie, "c.apps.test");
    expect(allowed.status).toBe(200);
  });
});

const fetch_ = (cookie: string, headers: Record<string, string>) =>
  SELF.fetch("https://a.apps.test/admin", { redirect: "manual", headers: { cookie, ...headers } });

describe("Cookie の分離", () => {
  it("転送する Cookie から shp.* だけを除き、ファンの Cookie は残す（公開・保護の両方）", async () => {
    for (const path of ["/", "/admin"]) {
      const res = await SELF.fetch(`https://a.apps.test${path}`, {
        redirect: "manual",
        headers: { cookie: `fan=1; ${ownerCookie}; __Secure-shp.session_token=x; other=2` },
      });
      expect((await echoed(res)).headers.cookie).toBe("fan=1; other=2");
    }
  });

  it("shp.* しか無ければ Cookie ヘッダー自体を渡さない", async () => {
    const res = await get("/", ownerCookie);
    expect((await echoed(res)).headers.cookie).toBeUndefined();
  });

  it("アプリが返す shp.* の Set-Cookie は捨て、他は通す", async () => {
    const res = await get("/?evil=1");
    expect(res.headers.getSetCookie()).toEqual(["fan=alpha; Path=/; HttpOnly"]);
  });

  it("ログインで付く Cookie はアプリの応答に混ざらず、ゲートウェイ自身の応答にだけ付く", async () => {
    const res = await post("/_gateway/login", OWNER);
    expect(cookieOf(res)).toMatch(/shp\.session_token=/);
  });
});

