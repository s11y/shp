import { SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { base, count, get, login, OWNER, post, resetDb, setupOwner, SETUP_TOKEN } from "./helpers";

beforeEach(resetDb);

describe("/_gateway/setup のセットアップトークン", () => {
  const open = (query: string) => get(`/_gateway/setup${query}`);

  it("トークンなしでは案内ページだけを返し、フォームを出さない", async () => {
    const res = await open("");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("shp setup");
    expect(html).not.toContain('name="password"');
  });

  it("間違ったトークンではフォームを出さず、送信も拒否する", async () => {
    expect(await (await open("?token=wrong")).text()).not.toContain('name="password"');
    expect((await post("/_gateway/setup", { ...OWNER, name: "x", token: "wrong" })).status).toBe(403);
    expect((await post("/_gateway/setup", { ...OWNER, name: "x" })).status).toBe(403);
    expect(await count("members")).toBe(0);
  });

  it("正しいトークンならフォームが出て、オーナーを作れる", async () => {
    expect(await (await open(`?token=${SETUP_TOKEN}`)).text()).toContain('name="password"');
    expect((await setupOwner()).status).toBe(302);
    expect(await count("members")).toBe(1);
  });

  it("入力が不正ならオーナーを作らずフォームを返す", async () => {
    const res = await post("/_gateway/setup", { token: SETUP_TOKEN, email: "bad", password: "short", name: "" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("メールアドレスの形式で入力してください");
    expect(await count("users")).toBe(0);
  });
});

describe("/_gateway/setup", () => {
  it("2 回送信してもオーナーは 1 人のまま", async () => {
    expect((await setupOwner()).status).toBe(302);
    const second = await post("/_gateway/setup", { token: SETUP_TOKEN, ...OWNER, email: "other@example.com", name: "Other" });
    expect(second.status).toBe(302);
    expect(await count("users")).toBe(1);
    expect(await count("account")).toBe(1);
    expect(await count("members")).toBe(1);
  });

  it("同時に送信してもオーナーは 1 人のまま", async () => {
    await Promise.all(
      ["a", "b", "c"].map((n) => post("/_gateway/setup", { token: SETUP_TOKEN, ...OWNER, email: `${n}@example.com`, name: n })),
    );
    expect(await count("users")).toBe(1);
    expect(await count("members")).toBe(1);
  });

  it("オーナーがいると /_gateway/login に転送する", async () => {
    await setupOwner();
    expect((await get("/_gateway/setup")).headers.get("location")).toBe("/_gateway/login");
  });

  it("オーナーがいない間は /_gateway/login が /_gateway/setup に転送する", async () => {
    expect((await get("/_gateway/login")).headers.get("location")).toBe("/_gateway/setup");
  });
});

describe("/_gateway/login", () => {
  beforeEach(async () => {
    await setupOwner();
  });

  it("正しいパスワードでログインすると shp. の Cookie が付き、next に戻る", async () => {
    const res = await post("/_gateway/login", { ...OWNER, next: "/admin?x=1" });
    expect(res.headers.get("location")).toBe("/admin?x=1");
    expect(res.headers.getSetCookie().some((c) => /^(__Secure-)?shp\.session_token=/.test(c))).toBe(true);
  });

  it("間違ったパスワードではログインできない", async () => {
    const res = await post("/_gateway/login", { email: OWNER.email, password: "wrong-password" });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(await res.text()).toContain("メールアドレスまたはパスワードが正しくありません");
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "/\\/evil.com", "javascript:alert(1)", "evil.com", "/_gateway/login", "/%0d%0a"])(
    "next=%s には戻さず / にする",
    async (next) => {
      const res = await post("/_gateway/login", { ...OWNER, next });
      expect(res.headers.get("location")).toBe(next === "/%0d%0a" ? "/%0d%0a" : "/");
    },
  );

  it("ログイン済みなら GET /_gateway/login は next に転送する", async () => {
    const cookie = (await login(OWNER.email, OWNER.password))!;
    expect((await get("/_gateway/login?next=/admin", cookie)).headers.get("location")).toBe("/admin");
    expect((await get("/_gateway/login?next=//evil.com", cookie)).headers.get("location")).toBe("/");
  });

  it("ログアウトするとセッションが無効になる", async () => {
    const cookie = (await login(OWNER.email, OWNER.password))!;
    expect((await get("/admin", cookie)).status).toBe(200);
    const out = await post("/_gateway/logout", {}, cookie);
    expect(out.headers.get("location")).toBe("/_gateway/login");
    expect((await get("/admin", cookie)).status).toBe(302);
  });

  it("別のオリジンからの POST は拒否する", async () => {
    const res = await SELF.fetch(`${base}/_gateway/login`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" },
      body: new URLSearchParams(OWNER),
    });
    expect(res.status).toBe(403);
  });

  it("公開のサインアップ API は閉じている", async () => {
    const res = await SELF.fetch(`${base}/_gateway/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: "x@example.com", password: "password-1234", name: "x" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await count("users")).toBe(1);
  });
});

describe("登録されていないホスト", () => {
  it("/_gateway/ のページも認証 API も 404", async () => {
    for (const path of ["/_gateway/login", "/_gateway/setup", "/_gateway/api/auth/ok"]) {
      expect((await get(path, undefined, "evil.example")).status).toBe(404);
    }
    expect((await post("/_gateway/setup", { token: SETUP_TOKEN, ...OWNER, name: "x" }, undefined, "evil.example")).status).toBe(404);
    expect(await count("users")).toBe(0);
  });
});

describe("ゲートウェイ自身のホスト", () => {
  const onGatewayHost = (path: string) => SELF.fetch(`https://gateway.apps.test${path}`, { redirect: "manual" });

  it("アプリが 1 つも無くてもセットアップ画面を出す", async () => {
    const res = await onGatewayHost(`/_gateway/setup?token=${SETUP_TOKEN}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('name="password"');
  });

  it("トップは管理画面へ送り、それ以外のパスはアプリへ渡さない", async () => {
    expect((await onGatewayHost("/")).headers.get("location")).toBe("/_gateway/");
    expect((await onGatewayHost("/admin")).status).toBe(404);
  });
});

describe("パスワード欄", () => {
  it("表示切り替えのボタンが付き、CSS はエスケープされずに出る", async () => {
    const html = await (await get(`/_gateway/setup?token=${SETUP_TOKEN}`)).text();
    expect(html).toContain('aria-controls="password"');
    expect(html).toContain('aria-label="パスワードを表示"');
    expect(html).toContain('"Hiragino Sans"');
    expect(html).not.toContain("&quot;Hiragino");
  });
});
