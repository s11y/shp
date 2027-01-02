import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index.ts";
import { completeSignup, openSignup } from "../src/auth/signup.ts";
import { issueMember } from "../src/auth/members.ts";
import { cookieOf, count, login, OWNER, resetDb, setupOwner, userId } from "./helpers";

const GATEWAY = "gateway.apps.test";
const CLIENT = { GOOGLE_CLIENT_ID: "client-id", GOOGLE_CLIENT_SECRET: "client-secret" };
const SETTING = { appId: "delta", termsUrl: "https://example.com/terms", privacyUrl: "https://example.com/privacy", termsVersion: "v1" };
const HANA = { sub: "g-hana", email: "hana@example.com", email_verified: true, name: "Hana", picture: "https://example.com/hana.png" };

type Init = { cookie?: string; fields?: Record<string, string>; origin?: string; env?: Record<string, unknown> };
/** The gateway with an OAuth client, which the other tests run without. */
async function call(path: string, { cookie, fields, origin, env: extra }: Init = {}, host = GATEWAY): Promise<Response> {
  return app.fetch(
    new Request(new URL(path, `https://${host}`), {
      method: fields ? "POST" : "GET",
      headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
      body: fields && new URLSearchParams(fields),
    }),
    { ...env, ...CLIENT, ...extra } as never,
  );
}

const enable = (setting: Record<string, string> = SETTING) =>
  env.DB.prepare("INSERT INTO settings (key, value) VALUES ('signup', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(setting)).run();
const disable = () => env.DB.prepare("DELETE FROM settings WHERE key = 'signup'").run();

let profile: Record<string, unknown>;
const tokenRequests: URLSearchParams[] = [];
const base64url = (value: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(value)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

beforeEach(async () => {
  await resetDb();
  await disable();
  await setupOwner();
  tokenRequests.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    if (request.url !== "https://oauth2.googleapis.com/token") throw new Error(`unexpected request to ${request.url}`);
    tokenRequests.push(new URLSearchParams(await request.text()));
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: "https://accounts.google.com", aud: CLIENT.GOOGLE_CLIENT_ID, iat: now, exp: now + 3600, ...profile };
    return Response.json({ access_token: "google-access", refresh_token: "google-refresh", id_token: `${base64url({ alg: "RS256" })}.${base64url(claims)}.sig`, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
  });
});
afterEach(() => vi.restoreAllMocks());

/** Goes to Google as `who` and comes back. */
async function google(who: Record<string, unknown> = HANA, path = "/_gateway/google") {
  profile = who;
  const start = await call(path);
  const url = new URL(start.headers.get("location")!);
  const back = await call(`/_gateway/api/auth/callback/google?code=c&state=${url.searchParams.get("state")}`, { cookie: cookieOf(start) });
  return { url, location: back.headers.get("location"), cookie: back.headers.getSetCookie().filter((c) => c.includes("session_token=") && !c.includes("Max-Age=0")).map((c) => c.split(";")[0]).join("; ") };
}
const agree = (cookie: string, termsVersion = "v1") => call("/_gateway/signup", { cookie, fields: { termsVersion } });
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const grants = () => rows("SELECT u.email, m.role, a.app_id, a.role AS app_role, a.space FROM members m JOIN users u ON u.id = m.user_id LEFT JOIN member_apps a ON a.user_id = m.user_id WHERE m.role <> 'owner'");
const GRANTED = [{ email: HANA.email, role: "member", app_id: "delta", app_role: "member", space: "own" }];

describe("Google へ行くまで", () => {
  it("本人の確認に要る範囲だけを求め、データベースには何も書かない", async () => {
    await enable();
    const before = await count("verification");
    const { url } = await google();
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(url.searchParams.get("redirect_uri")).toBe(`https://${GATEWAY}/_gateway/api/auth/callback/google`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(await count("verification")).toBe(before);
  });

  it("別のブラウザで始めた戻り先では、ログインできない", async () => {
    await enable();
    profile = HANA;
    const state = new URL((await call("/_gateway/google")).headers.get("location")!).searchParams.get("state");
    const back = await call(`/_gateway/api/auth/callback/google?code=c&state=${state}`);
    expect(back.headers.get("location")).toMatch(/\/_gateway\/login\?error=/);
    expect(tokenRequests).toHaveLength(0);
    expect(await count("users")).toBe(1);
  });

  it("アプリのホストでは始められず、ほかの入口からも Google を使えない", async () => {
    await enable();
    expect((await call("/_gateway/google", {}, "d.apps.test")).status).toBe(404);
    expect((await call("/_gateway/signup", {}, "d.apps.test")).status).toBe(404);
    expect((await call("/_gateway/api/auth/callback/google?code=c&state=s", {}, "d.apps.test")).status).toBe(404);
    const direct = await app.fetch(
      new Request(`https://${GATEWAY}/_gateway/api/auth/sign-in/social`, { method: "POST", headers: { "content-type": "application/json", origin: `https://${GATEWAY}` }, body: JSON.stringify({ provider: "google" }) }),
      { ...env, ...CLIENT } as never,
    );
    expect(direct.ok).toBe(false);
  });
});

describe("登録", () => {
  beforeEach(() => enable());

  it("同意するまで何も使えず、同意すると自分のスペースだけが開く", async () => {
    const { location, cookie } = await google(HANA, "/_gateway/google?app=delta");
    expect(location).toBe("/_gateway/signup?app=delta");
    const html = await (await call(location!, { cookie })).text();
    for (const text of ["delta に登録する", HANA.email, SETTING.termsUrl, SETTING.privacyUrl, "同意して始める"]) expect(html).toContain(text);
    expect(await grants()).toEqual([]);
    expect((await call("/_gateway/open/delta", { cookie })).status).toBe(403);
    expect((await call("/_gateway/", { cookie })).headers.get("location")).toBe("/_gateway/signup");

    const done = await agree(cookie);
    expect(done.headers.get("location")).toBe("/_gateway/open/delta");
    expect(await grants()).toEqual(GRANTED);
    expect(await rows("SELECT u.email, a.version FROM agreements a JOIN users u ON u.id = a.user_id")).toEqual([{ email: HANA.email, version: "v1" }]);

    const handoff = new URL((await call("/_gateway/open/delta", { cookie })).headers.get("location")!);
    expect(handoff.host).toBe("d.apps.test");
    const arrived = await call(handoff.pathname + handoff.search, {}, "d.apps.test");
    expect(arrived.headers.get("location")).toBe("/members");
    expect((await call("/members", { cookie: cookieOf(arrived) }, "d.apps.test")).status).toBe(200);
  });

  it("Google のトークンと写真は保存しない", async () => {
    await google();
    expect(await rows("SELECT access_token, refresh_token, id_token, scope IS NULL AS no_scope, password FROM account WHERE provider_id = 'google'")).toMatchObject([{ access_token: null, refresh_token: null, id_token: null, password: null }]);
    expect(await rows(`SELECT name, image FROM users WHERE email = '${HANA.email}'`)).toEqual([{ name: "Hana", image: null }]);
  });

  it.each([
    ["無い", { name: undefined }, "hana"],
    ["長い", { name: `${"あ".repeat(59)}😀い` }, "あ".repeat(59)],
  ])("Google の名前が%sとき、使える名前にする", async (_, over, name) => {
    await google({ ...HANA, ...over });
    expect(await rows(`SELECT name FROM users WHERE email = '${HANA.email}'`)).toEqual([{ name }]);
  });

  it("二重に送っても、記録と権限は 1 つ", async () => {
    const { cookie } = await google();
    await Promise.all([agree(cookie), agree(cookie), agree(cookie)]);
    expect(await grants()).toEqual(GRANTED);
    expect(await count("agreements")).toBe(1);
  });

  it("途中でやめた人がもう一度来ると、同じ人として同じ画面に着く", async () => {
    await google();
    const id = await userId(HANA.email);
    const again = await google();
    expect(await (await call(again.location!, { cookie: again.cookie })).text()).toContain("同意して始める");
    expect(await userId(HANA.email)).toBe(id);
  });

  it("登録した人は、次からは登録画面を通らない", async () => {
    await agree((await google()).cookie);
    const again = await google(HANA, "/_gateway/google?app=delta");
    expect((await call(again.location!, { cookie: again.cookie })).headers.get("location")).toBe("/_gateway/open/delta");
    const plain = await google();
    expect((await call(plain.location!, { cookie: plain.cookie })).headers.get("location")).toBe("/_gateway/");
  });

  it("開いている間に規約の版が変わったら、もう一度見せる", async () => {
    const { cookie } = await google();
    await enable({ ...SETTING, termsVersion: "v2" });
    expect(await (await agree(cookie, "v1")).text()).toContain("利用規約が新しくなりました");
    expect(await count("agreements")).toBe(0);
    await agree(cookie, "v2");
    expect(await rows("SELECT version FROM agreements")).toEqual([{ version: "v2" }]);
  });

  it("「やめる」で、その人の情報が消える", async () => {
    const { cookie } = await google();
    expect((await call("/_gateway/signup/cancel", { cookie, fields: {} })).headers.get("location")).toBe("/_gateway/login");
    expect(await count("users")).toBe(1);
    expect((await call("/_gateway/signup", { cookie })).headers.get("location")).toBe("/_gateway/login");
  });

  it("登録した人とオーナーは、「やめる」を送っても消えない", async () => {
    const { cookie } = await google();
    await agree(cookie);
    for (const c of [cookie, (await login(OWNER.email, OWNER.password, GATEWAY))!]) await call("/_gateway/signup/cancel", { cookie: c, fields: {} });
    expect(await count("users")).toBe(2);
  });

  it("別のサイトからの送信は断る", async () => {
    const { cookie } = await google();
    for (const path of ["/_gateway/signup", "/_gateway/signup/cancel"]) {
      expect((await call(path, { cookie, fields: { termsVersion: "v1" }, origin: "https://evil.example" })).status).toBe(403);
    }
    expect(await grants()).toEqual([]);
    expect(await count("users")).toBe(2);
  });

  it("24 時間同意しなかった人は、次の登録で消える。ほかの人は残る", async () => {
    await agree((await google({ ...HANA, sub: "g-member", email: "member@example.com" })).cookie);
    await google({ ...HANA, sub: "g-old", email: "old@example.com" });
    await google({ ...HANA, sub: "g-new", email: "new@example.com" });
    await env.DB.prepare("UPDATE users SET created_at = ? WHERE email IN ('old@example.com', 'member@example.com', ?)").bind(Date.now() - 25 * 60 * 60 * 1000, OWNER.email).run();
    await agree((await google()).cookie);
    expect(await rows("SELECT email FROM users ORDER BY email")).toEqual([{ email: OWNER.email }, { email: HANA.email }, { email: "member@example.com" }, { email: "new@example.com" }]);
  });

  it("オーナーが追加したメンバーは、この処理では変わらない", async () => {
    await issueMember(env, `https://${GATEWAY}`, { name: "m", email: "m@example.com", role: "member", apps: { delta: "member" } });
    const before = await grants();
    await completeSignup(env.DB, await userId("m@example.com"), (await openSignup(env.DB))!);
    expect(await grants()).toEqual(before);
    expect(await count("agreements")).toBe(0);
  });

  it("登録した人に、見ていない版の同意は付かない", async () => {
    await agree((await google()).cookie);
    await completeSignup(env.DB, await userId(HANA.email), { ...(await openSignup(env.DB))!, termsVersion: "v2" });
    expect(await rows("SELECT version FROM agreements")).toEqual([{ version: "v1" }]);
  });
});

describe("断る相手", () => {
  const refused = async (who: Record<string, unknown>, code: string, text: string) => {
    const users = await count("users");
    const { location, cookie } = await google(who);
    const url = new URL(location!, `https://${GATEWAY}`);
    expect([url.pathname, url.searchParams.get("error")]).toEqual(["/_gateway/login", code]);
    expect(cookie).toBe("");
    expect(await count("users")).toBe(users);
    expect(await (await call(url.pathname + url.search)).text()).toContain(text);
  };

  it("メールアドレスが確認されていない Google アカウント", async () => {
    await enable();
    await refused({ ...HANA, email_verified: false }, "email_not_verified", "確認が済んでいません");
  });

  it("パスワードの人と同じメールアドレスの Google アカウント", async () => {
    await enable();
    await refused({ ...HANA, email: OWNER.email }, "account_not_linked", "パスワードで登録されています");
    expect(await rows("SELECT provider_id FROM account")).toEqual([{ provider_id: "credential" }]);
  });

  it("受け付けていないときの、登録していない人", () => refused(HANA, "signup_disabled", "新しい登録は受け付けていません"));

  it("知らないエラーの番号は、そのまま画面に出さない", async () => {
    for (const code of ["<b>x</b>", "constructor"]) {
      const html = await (await call(`/_gateway/login?error=${encodeURIComponent(code)}`)).text();
      expect(html).toContain("Google でログインできませんでした");
      expect(html).not.toContain("<b>x</b>");
    }
  });
});

describe("受け付けを止める", () => {
  it("登録した人はログインでき、途中の人は登録できない", async () => {
    await enable();
    await agree((await google()).cookie);
    const late = await google({ ...HANA, sub: "g-late", email: "late@example.com" });
    await disable();
    expect((await call((await google()).location!, { cookie: (await google()).cookie })).headers.get("location")).toBe("/_gateway/");
    expect(await (await call("/_gateway/signup", { cookie: late.cookie })).text()).toContain("登録を受け付けていません");
    expect(await (await agree(late.cookie)).text()).toContain("登録を受け付けていません");
    expect(await grants()).toEqual(GRANTED);
  });

  it.each([
    ["アプリが自分のスペースに対応していない", { ...SETTING, appId: "gamma" }],
    ["アプリが無い", { ...SETTING, appId: "nowhere" }],
  ])("%sと、受け付けない", async (_, setting) => {
    await enable(setting);
    expect(await openSignup(env.DB)).toBeNull();
  });

  it("オーナーがいないうちは受け付けない", async () => {
    await enable();
    await resetDb();
    expect(await openSignup(env.DB)).toBeNull();
  });
});

describe("ログイン画面", () => {
  const page = async (host: string, extra?: Init) => (await call("/_gateway/login", extra, host)).text();

  it("自分のスペースがあるアプリと gateway に、gateway のホストへ行くボタンを出す", async () => {
    await enable();
    expect(await page("d.apps.test")).toContain(`href="https://${GATEWAY}/_gateway/google?app=delta"`);
    expect(await page(GATEWAY)).toContain(`href="https://${GATEWAY}/_gateway/google"`);
    expect(await page("c.apps.test")).not.toContain("Google");
  });

  it("受け付けを止めても、ログインのためのボタンは残る", async () => {
    await enable();
    expect(await page(GATEWAY)).toContain("続けて登録できます");
    await disable();
    const html = await page(GATEWAY);
    expect(html).toContain("Google で続ける");
    expect(html).not.toContain("続けて登録できます");
  });

  it("OAuth クライアントが無ければ、設定があっても Google は出ない", async () => {
    await enable();
    const off = { env: { GOOGLE_CLIENT_SECRET: undefined } };
    expect(await page(GATEWAY, off)).not.toContain("Google");
    expect(await (await call("/_gateway/login?error=access_denied", off)).text()).not.toContain("Google");
    expect((await call("/_gateway/google", off)).status).toBe(404);
    expect((await call("/_gateway/api/auth/callback/google?code=c&state=s", off)).status).toBe(404);
  });
});
