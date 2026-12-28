import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { verifyIdentity, type AppId } from "@shp/app-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { issueMember } from "../src/auth/members.ts";
import { count, get, login, OWNER, resetDb, setupOwner, cookieOf } from "./helpers";

const GATEWAY = "gateway.apps.test";
const publicKey = () => JSON.parse(env.IDENTITY_PUBLIC_KEY) as JsonWebKey;

let ownerCookie = "";

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("DELETE FROM handoff_tokens").run();
  await setupOwner();
  ownerCookie = (await login(OWNER.email, OWNER.password, GATEWAY))!;
});

// Opens an app from the dashboard and returns the sso URL the browser is sent to.
async function open(appId: string, cookie = ownerCookie) {
  const res = await get(`/_gateway/open/${appId}`, cookie, GATEWAY);
  expect(res.status).toBe(303);
  return new URL(res.headers.get("location")!);
}

const follow = (url: URL, cookie?: string) => get(`${url.pathname}${url.search}`, cookie, url.host);

describe("ダッシュボードから管理画面へ", () => {
  it("open は 303 で、アプリのホストの sso URL（トークン付き）へ送る", async () => {
    const url = await open("alpha");
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe("hana.example"); // custom ドメインを優先する
    expect(url.pathname).toBe("/_gateway/sso");
    expect(url.searchParams.get("token")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("sso を開くとアプリのホストにセッション Cookie ができ、/admin に検証できる x-shp-identity が届く", async () => {
    const url = await open("alpha");
    const res = await follow(url);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const cookie = cookieOf(res);
    expect(cookie).toMatch(/shp\.session_token=/);

    const admin = await get("/admin", cookie, url.host);
    expect(admin.status).toBe(200);
    const seen = (await admin.json()) as { headers: Record<string, string> };
    const ok = await verifyIdentity(seen.headers["x-shp-identity"]!, { publicKeys: [publicKey()], audience: "alpha" as AppId });
    expect(ok).toMatchObject({ ok: true, identity: { email: OWNER.email, role: "owner" } });
  });

  it("トークンは 1 回しか使えない", async () => {
    const url = await open("alpha");
    expect((await follow(url)).headers.get("set-cookie")).not.toBeNull();
    const again = await follow(url);
    expect(again.status).toBe(303);
    expect(again.headers.get("location")).toBe("/_gateway/login?next=%2Fadmin");
    expect(again.headers.get("set-cookie")).toBeNull();
  });

  it("期限切れのトークンは使えない", async () => {
    const url = await open("alpha");
    await env.DB.prepare("UPDATE handoff_tokens SET expires_at = ?").bind(Math.floor(Date.now() / 1000) - 1).run();
    const res = await follow(url);
    expect(res.headers.get("location")).toBe("/_gateway/login?next=%2Fadmin");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("別のホストでは使えず、本来のホストでも使えなくならない", async () => {
    const url = await open("alpha");
    const other = await get(`${url.pathname}${url.search}`, undefined, "a.apps.test");
    expect(other.headers.get("location")).toBe("/_gateway/login?next=%2Fadmin");
    expect(other.headers.get("set-cookie")).toBeNull();
    expect((await follow(url)).headers.get("set-cookie")).not.toBeNull();
  });

  it("トークンはハッシュで保存し、生の値は残さない", async () => {
    const url = await open("alpha");
    const stored = await env.DB.prepare("SELECT token_hash FROM handoff_tokens").first<{ token_hash: string }>();
    expect(stored!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored!.token_hash).not.toContain(url.searchParams.get("token")!);
  });

  it("そのホストにすでに同じ人のセッションがあれば Cookie は増やさず、トークンだけ消費する", async () => {
    const first = cookieOf(await follow(await open("alpha")));
    const url = await open("alpha");
    const res = await follow(url, first);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await count("handoff_tokens")).toBe(0);
  });

  it("admin 権限が要るアプリを member が開こうとすると 403（トークンは作らない）", async () => {
    const r = await issueMember(env, `https://${GATEWAY}`, { name: "m", email: "m@example.com", role: "member", apps: { alpha: "member" } });
    const cookie = (await login("m@example.com", r.password!, GATEWAY))!;
    expect((await get("/_gateway/open/alpha", cookie, GATEWAY)).status).toBe(403);
    expect(await count("handoff_tokens")).toBe(0);
  });

  it("トークンを作ったあとで権限を外された人は、sso を開いてもログインできない", async () => {
    const r = await issueMember(env, `https://${GATEWAY}`, { name: "m", email: "m3@example.com", role: "member", apps: { alpha: "admin" } });
    const url = await open("alpha", (await login("m3@example.com", r.password!, GATEWAY))!);
    await env.DB.prepare("DELETE FROM member_apps").run();
    expect((await follow(url)).headers.get("set-cookie")).toBeNull();
  });

  it("admin を持たないアプリと未知のアプリは 404", async () => {
    expect((await get("/_gateway/open/beta-site", ownerCookie, GATEWAY)).status).toBe(404);
    expect((await get("/_gateway/open/nope", ownerCookie, GATEWAY)).status).toBe(404);
  });

  it("未ログインなら next 付きでログインへ送る", async () => {
    const res = await get("/_gateway/open/alpha", undefined, GATEWAY);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/_gateway/login?next=%2F_gateway%2Fopen%2Falpha");
  });

  it("open はゲートウェイのホスト以外では 404、sso はゲートウェイのホストでは 404", async () => {
    expect((await get("/_gateway/open/alpha", ownerCookie, "a.apps.test")).status).toBe(404);
    expect((await get("/_gateway/sso?token=x", ownerCookie, GATEWAY)).status).toBe(404);
  });

  it("Better Auth の HTTP からは handoff-session を呼べない", async () => {
    const res = await fetchPost("/_gateway/api/auth/handoff-session", { userId: "x" });
    expect(res.status).toBe(404);
  });
});

describe("ダッシュボードのボタン", () => {
  it("admin を持つアプリにだけ「管理画面を開く」が出る", async () => {
    const html = await (await get("/_gateway/", ownerCookie, GATEWAY)).text();
    expect(html).toContain('href="/_gateway/open/alpha"');
    expect(html).toContain("管理画面を開く");
    expect(html).not.toContain("/_gateway/open/beta-site");
  });

  it("access を満たさない運営者にはボタンを出さない", async () => {
    const r = await issueMember(env, `https://${GATEWAY}`, { name: "m", email: "m2@example.com", role: "member", apps: {} });
    const cookie = (await login("m2@example.com", r.password!, GATEWAY))!;
    const res = await get("/_gateway/", cookie, GATEWAY);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("管理画面を開く");
  });
});

const fetchPost = (path: string, body: unknown) =>
  SELF.fetch(`https://a.apps.test${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json", origin: "https://a.apps.test" },
    body: JSON.stringify(body),
  });
