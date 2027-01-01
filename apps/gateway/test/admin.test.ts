import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { issueMember } from "../src/auth/members.ts";
import type { AppRole, MemberRole } from "../src/domain/member.ts";
import * as helpers from "./helpers";
import { cookieOf, count, HOST, OWNER, ownerCount, resetDb, setupOwner, userId } from "./helpers";

const GATEWAY = "gateway.apps.test";
const base = `https://${GATEWAY}`;
const get = (path: string, cookie?: string, host = GATEWAY) => helpers.get(path, cookie, host);
const post = (path: string, fields: Record<string, string>, cookie?: string, host = GATEWAY) => helpers.post(path, fields, cookie, host);
const login = (email: string, password: string, host = GATEWAY) => helpers.login(email, password, host);

async function signedIn(email: string, role: MemberRole, apps: Record<string, AppRole> = {}) {
  const r = await issueMember(env, base, { name: email, email, role, apps });
  return (await login(email, r.password!))!;
}

let owner = "";

beforeEach(async () => {
  await resetDb();
  await setupOwner();
  owner = (await login(OWNER.email, OWNER.password))!;
});

const add = (cookie: string, email: string, role: MemberRole = "member", name = "新人") =>
  post("/_gateway/members", { name, email, role }, cookie);

describe("ダッシュボード", () => {
  it("ログインしていなければログイン画面へ送る", async () => {
    const res = await get("/_gateway/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/_gateway/login");
  });

  it("入っているアプリの名前・バージョン・ホスト名を一覧にする", async () => {
    const html = await (await get("/_gateway/", owner)).text();
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
    expect(html).toContain("ダッシュボード");
    expect(html).toContain("alpha");
    expect(html).toContain("v1.0.0");
    expect(html).toContain('href="https://a.apps.test/"');
    expect(html).toContain('href="https://hana.example/"');
  });

  it("タブ名は、アプリのホストではアプリの ID、ゲートウェイ自身のホストでは shp", async () => {
    const title = async (path: string, cookie?: string, host?: string) => (await (await get(path, cookie, host)).text()).match(/<title>(.*?)<\/title>/)?.[1];
    expect(await title("/_gateway/login", undefined, HOST)).toBe("alpha");
    expect(await title("/_gateway/login")).toBe("shp");
    expect(await title("/_gateway/account", owner)).toBe("shp");
  });

  it("役割を持たないユーザーは 403", async () => {
    await env.DB.prepare("DELETE FROM members WHERE role <> 'owner'").run();
    const c = await signedIn("x@example.com", "member");
    await env.DB.prepare("DELETE FROM members WHERE user_id = ?").bind(await userId("x@example.com")).run();
    expect((await get("/_gateway/", c)).status).toBe(403);
  });
});

describe("メンバー管理の権限", () => {
  it("member は画面も操作も 403", async () => {
    const c = await signedIn("m@example.com", "member");
    expect((await get("/_gateway/members", c)).status).toBe(403);
    expect((await add(c, "n@example.com")).status).toBe(403);
    expect((await post(`/_gateway/members/${await userId(OWNER.email)}/delete`, {}, c)).status).toBe(403);
    expect(await ownerCount()).toBe(1);
  });

  it("member のサイドバーにメンバーは出ない", async () => {
    const c = await signedIn("m@example.com", "member");
    const html = await (await get("/_gateway/", c)).text();
    expect(html).toContain("ダッシュボード");
    expect(html).toContain("アカウント");
    expect(html).not.toContain(">メンバー<");
  });

  it("admin はメンバーを追加・変更・再発行・削除できる", async () => {
    const c = await signedIn("ad@example.com", "admin");
    const res = await post("/_gateway/members", { name: "新人", email: "shinjin@example.com", role: "member", "app-gamma": "member", "app-alpha": "" }, c);
    expect(res.status).toBe(200);
    const password = (await res.text()).match(/<code[^>]*>([A-Za-z0-9]{16})<\/code>/)![1]!;
    const cookie = (await login("shinjin@example.com", password))!;
    expect((await get("/members/x", cookie, "c.apps.test")).status).toBe(200);
    const id = await userId("shinjin@example.com");
    expect((await post(`/_gateway/members/${id}/update`, { name: "変更後", email: "shinjin@example.com", role: "member" }, c)).status).toBe(200);
    expect((await post(`/_gateway/members/${id}/reset`, {}, c)).status).toBe(200);
    expect((await post(`/_gateway/members/${id}/delete`, {}, c)).status).toBe(200);
    expect(await (await get("/_gateway/members", c)).text()).not.toContain("shinjin@example.com");
  });

  it("admin はオーナーや管理者を追加できず、オーナーを変更・再発行・削除できない", async () => {
    const c = await signedIn("ad@example.com", "admin");
    expect((await add(c, "n@example.com", "owner")).status).toBe(422);
    expect((await add(c, "n@example.com", "admin")).status).toBe(422);
    const ownerId = await userId(OWNER.email);
    const html = await (await get("/_gateway/members", c)).text();
    expect(html).toContain(OWNER.email);
    expect(html).not.toContain(`/_gateway/members/${ownerId}/`);
    expect(html).not.toContain('<option value="owner"');
    for (const res of [
      await post(`/_gateway/members/${ownerId}/update`, { name: "x", email: OWNER.email, role: "member" }, c),
      await post(`/_gateway/members/${ownerId}/reset`, {}, c),
      await post(`/_gateway/members/${ownerId}/delete`, {}, c),
    ]) {
      expect(res.status).toBe(422);
      expect(await res.text()).toContain("このメンバーを変更する権限がありません");
    }
    expect(await ownerCount()).toBe(1);
    expect(await login(OWNER.email, OWNER.password)).not.toBeNull();
  });

  it("admin はメンバーをオーナーや管理者に変えられない", async () => {
    const c = await signedIn("ad@example.com", "admin");
    await signedIn("m@example.com", "member");
    const res = await post(`/_gateway/members/${await userId("m@example.com")}/update`, { name: "m", email: "m@example.com", role: "admin" }, c);
    expect(res.status).toBe(422);
    const row = await env.DB.prepare("SELECT role FROM members WHERE user_id = ?").bind(await userId("m@example.com")).first();
    expect(row).toEqual({ role: "member" });
  });

  it("member のダッシュボードには、使えるアプリだけが出る", async () => {
    const html = await (await get("/_gateway/", await signedIn("m@example.com", "member", { gamma: "member" }))).text();
    expect(html).toContain("https://c.apps.test/");
    expect(html).not.toContain("https://a.apps.test/");
  });

  it("ログインしていない POST は 401、別オリジンの POST は 403", async () => {
    expect((await add("", "n@example.com")).status).toBe(401);
    const res = await SELF.fetch(`${base}/_gateway/members`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: owner, origin: "https://evil.example" },
      body: new URLSearchParams({ name: "n", email: "n@example.com", role: "member" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("オーナーの操作", () => {
  it("追加するとパスワードが 1 度だけ表示され、新しいユーザーがそれでログインできる", async () => {
    const res = await add(owner, "new@example.com", "admin", "新人さん");
    expect(res.status).toBe(200);
    const html = await res.text();
    const password = html.match(/<code[^>]*>([A-Za-z0-9]{16})<\/code>/)?.[1];
    expect(password).toBeDefined();
    expect(html).toContain("新人さん さんのパスワード");

    const again = await (await get("/_gateway/members", owner)).text();
    expect(again).toContain("new@example.com");
    expect(again).not.toContain(password!);

    const cookie = await login("new@example.com", password!);
    expect(cookie).not.toBeNull();
    expect((await get("/_gateway/members", cookie!)).status).toBe(200);
  });

  it("入力が不正なら追加せずエラーを出す", async () => {
    const res = await add(owner, "not-an-email");
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("メールアドレスの形式で入力してください");
    expect((await add(owner, OWNER.email)).status).toBe(422);
  });

  it("役割を変えると、その人の権限が変わる", async () => {
    const c = await signedIn("m@example.com", "member");
    expect((await get("/_gateway/members", c)).status).toBe(403);
    const res = await post(`/_gateway/members/${await userId("m@example.com")}/update`, { name: "M", email: "m@example.com", role: "admin" }, owner);
    expect(res.status).toBe(200);
    expect((await get("/_gateway/members", c)).status).toBe(200);
  });

  it("パスワード再発行は新しいパスワードを 1 度だけ表示し、古いログインを無効にする", async () => {
    const r = await issueMember(env, base, { name: "M", email: "m@example.com", role: "member", apps: {} });
    const html = await (await post(`/_gateway/members/${await userId("m@example.com")}/reset`, {}, owner)).text();
    const fresh = html.match(/<code[^>]*>([A-Za-z0-9]{16})<\/code>/)?.[1];
    expect(fresh).toBeDefined();
    expect(await login("m@example.com", r.password!)).toBeNull();
    expect(await login("m@example.com", fresh!)).not.toBeNull();
  });

  it("他のメンバーを削除できる", async () => {
    await signedIn("m@example.com", "member");
    const res = await post(`/_gateway/members/${await userId("m@example.com")}/delete`, {}, owner);
    expect(res.status).toBe(200);
    expect(await login("m@example.com", "whatever12")).toBeNull();
  });

  it("自分自身は削除できない", async () => {
    const res = await post(`/_gateway/members/${await userId(OWNER.email)}/delete`, {}, owner);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("自分自身には使えない操作です");
    expect(await ownerCount()).toBe(1);
  });

  it("最後のオーナーは降格できない", async () => {
    const res = await post(`/_gateway/members/${await userId(OWNER.email)}/update`, { name: "Owner", email: OWNER.email, role: "admin" }, owner);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("最後のオーナーは変更・削除できません");
    expect(await ownerCount()).toBe(1);
  });
});

describe("アカウント", () => {
  it("名前とメールアドレスを変えられる", async () => {
    const res = await post("/_gateway/account/profile", { name: "新しい名前", email: "New@Example.com" }, owner);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("保存しました");
    expect(await login("new@example.com", OWNER.password)).not.toBeNull();
  });

  it("他の人と同じメールアドレスには変えられない", async () => {
    await signedIn("m@example.com", "member");
    const res = await post("/_gateway/account/profile", { name: "Owner", email: "m@example.com" }, owner);
    expect(res.status).toBe(422);
    // What was typed is drawn again but not stored, so the save button must not wait for a change.
    expect(await res.text()).not.toContain("data-save=");
    expect(await (await get("/_gateway/account", owner)).text()).toMatch(/<form[^>]*data-save=/);
    expect(await login(OWNER.email, OWNER.password)).not.toBeNull();
  });

  it("パスワード変更には現在のパスワードが要る", async () => {
    const wrong = await post("/_gateway/account/password", { currentPassword: "wrong-password", newPassword: "brand-new-pass-1", confirmPassword: "brand-new-pass-1" }, owner);
    expect(wrong.status).toBe(422);
    expect(await wrong.text()).toContain("現在のパスワードが正しくありません");
    expect(await login(OWNER.email, "brand-new-pass-1")).toBeNull();

    const ok = await post("/_gateway/account/password", { currentPassword: OWNER.password, newPassword: "brand-new-pass-1", confirmPassword: "brand-new-pass-1" }, owner);
    expect(ok.status).toBe(302);
    expect(await login(OWNER.email, "brand-new-pass-1")).not.toBeNull();
    expect(await login(OWNER.email, OWNER.password)).toBeNull();
  });

  it("新しいパスワードが確認と違う、または短いときは変えない", async () => {
    const mismatch = await post("/_gateway/account/password", { currentPassword: OWNER.password, newPassword: "brand-new-pass-1", confirmPassword: "other-pass-123" }, owner);
    expect(mismatch.status).toBe(422);
    const short = await post("/_gateway/account/password", { currentPassword: OWNER.password, newPassword: "short", confirmPassword: "short" }, owner);
    expect(short.status).toBe(422);
    expect(await login(OWNER.email, OWNER.password)).not.toBeNull();
  });

  it("ログインしていなければログイン画面へ送る", async () => {
    expect((await get("/_gateway/account")).headers.get("location")).toBe("/_gateway/login");
  });
});

describe("アプリのホストで開いた管理画面", () => {
  const follow = (res: Response, cookie?: string) => {
    const url = new URL(res.headers.get("location")!);
    return get(`${url.pathname}${url.search}`, cookie, url.host);
  };
  let onApp = "";
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM handoff_tokens").run();
    onApp = (await login(OWNER.email, OWNER.password, HOST))!;
  });

  it.each(["/_gateway/", "/_gateway/members", "/_gateway/account"])("%s はゲートウェイのホストへ移り、ログインし直さずに開ける", async (path) => {
    const moved = await get(path, onApp, HOST);
    expect(moved.status).toBe(303);
    expect(moved.headers.get("cache-control")).toBe("no-store");
    expect(new URL(moved.headers.get("location")!).host).toBe(GATEWAY);
    const arrived = await follow(moved);
    expect(arrived.headers.get("location")).toBe(path);
    expect((await get(path, cookieOf(arrived))).status).toBe(200);
    expect((await follow(moved)).headers.get("set-cookie")).toBeNull(); // 2 回目は使えない
  });

  it("ログインしていなければトークンを作らず、ゲートウェイのホストの同じ画面へ送る", async () => {
    const res = await get("/_gateway/account?x=1", undefined, HOST);
    expect(res.headers.get("location")).toBe(`${base}/_gateway/account`);
    expect(await count("handoff_tokens")).toBe(0);
  });

  it("members を開けない人は、移った先でも 403", async () => {
    const r = await issueMember(env, base, { name: "m", email: "m@example.com", role: "member", apps: {} });
    const arrived = await follow(await get("/_gateway/members", (await login("m@example.com", r.password!, HOST))!, HOST));
    expect((await get("/_gateway/members", cookieOf(arrived))).status).toBe(403);
  });

  it("トークンを作ったあとで役割を外された人は、ログインできない", async () => {
    const r = await issueMember(env, base, { name: "m", email: "m@example.com", role: "member", apps: {} });
    const moved = await get("/_gateway/account", (await login("m@example.com", r.password!, HOST))!, HOST);
    await env.DB.prepare("DELETE FROM members WHERE user_id = ?").bind(await userId("m@example.com")).run();
    const arrived = await follow(moved);
    expect(arrived.status).toBe(403);
    expect(arrived.headers.get("set-cookie")).toBeNull();
  });

  it("ゲートウェイ行きのトークンは、アプリのホストでは使えない", async () => {
    const url = new URL((await get("/_gateway/account", onApp, HOST)).headers.get("location")!);
    expect((await get(`${url.pathname}${url.search}`, undefined, HOST)).headers.get("set-cookie")).toBeNull();
  });

  it.each(["https://evil.example/", "//evil.example", "/_gateway/logout", "/admin"])("next=%s には送らず、ダッシュボードを開く", async (next) => {
    const url = new URL((await get("/_gateway/account", onApp, HOST)).headers.get("location")!);
    url.searchParams.set("next", next);
    expect((await get(`${url.pathname}${url.search}`)).headers.get("location")).toBe("/_gateway/");
  });

  it("POST は 404 で、何も変えない", async () => {
    expect((await post("/_gateway/members", { name: "n", email: "n@example.com", role: "member" }, onApp, HOST)).status).toBe(404);
    expect(await count("users")).toBe(1);
  });

  it("片方のホストでログアウトすると、両方のホストで終わる", async () => {
    const onGateway = cookieOf(await follow(await get("/_gateway/account", onApp, HOST)));
    await post("/_gateway/logout", {}, onApp, HOST);
    expect((await get("/_gateway/account", onGateway)).headers.get("location")).toBe("/_gateway/login");
  });
});

describe("ゲートウェイの前のホスト", () => {
  it("どのパスも、クエリーを付けたまま今のホストへ送る", async () => {
    for (const path of ["/", "/_gateway/account", "/_gateway/setup?token=x"]) {
      const res = await get(path, undefined, "old-gateway.apps.test");
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`${base}${path}`);
    }
  });
});
