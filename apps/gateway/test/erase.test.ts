import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { verifyIdentity, type AppId } from "@shp/app-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { removeMember } from "../src/auth/erase.ts";
import { issueMember } from "../src/auth/members.ts";
import { count, get, login, OWNER, post, resetDb, setupOwner, userId } from "./helpers";

const GATEWAY = "gateway.apps.test";
const PASSWORDS = new Map<string, string>();

async function person(email: string, space: "shared" | "own", role: "member" | "admin" = "member") {
  const { password } = await issueMember(env, `https://${GATEWAY}`, { name: "Hana", email, role, apps: { delta: "member" } });
  PASSWORDS.set(email, password!);
  const id = await userId(email);
  await env.DB.prepare("UPDATE member_apps SET space = ? WHERE user_id = ?").bind(space, id).run();
  return id;
}
const signIn = async (email: string) => (await login(email, email === OWNER.email ? OWNER.password : PASSWORDS.get(email)!, GATEWAY))!;

/** Whom delta was asked to erase since the last look, as it verified them. */
let seen = 0;
async function erased() {
  const all = (await (await SELF.fetch("https://d.apps.test/__erased")).json()) as { host: string; token: string }[];
  const fresh = all.slice(seen);
  seen = all.length;
  return Promise.all(
    fresh.map(async ({ host, token }) => {
      const r = await verifyIdentity(token, { publicKeys: [JSON.parse(env.IDENTITY_PUBLIC_KEY)], audience: "delta" as AppId });
      return r.ok && { host, sub: r.identity.sub, space: r.identity.space, role: r.identity.role };
    }),
  );
}

beforeEach(async () => {
  await resetDb();
  await setupOwner();
  await erased();
});

describe("自分でアカウントを削除する", () => {
  const leave = async (email: string, cookie?: string) => post("/_gateway/account/delete", {}, cookie ?? (await signIn(email)), GATEWAY);

  it("アプリの中身を消してから、利用者とログインをすべて消す", async () => {
    const id = await person("hana@example.com", "own");
    await person("sora@example.com", "own");
    const cookie = await signIn("hana@example.com");
    const page = await (await get("/_gateway/account", cookie, GATEWAY)).text();
    expect(page).toContain("アカウントを削除しますか？");

    const res = await leave("hana@example.com", cookie);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("アカウントを削除しました");
    expect(res.headers.getSetCookie().some((c) => c.includes("session_token=;"))).toBe(true);
    expect(await erased()).toEqual([{ host: "d.apps.test", sub: id, space: "own", role: "member" }]);
    expect((await env.DB.prepare("SELECT email FROM users ORDER BY email").all()).results).toEqual([{ email: OWNER.email }, { email: "sora@example.com" }]);
    for (const table of ["account", "session", "members", "member_apps"]) {
      expect((await env.DB.prepare(`SELECT 1 FROM ${table} WHERE user_id = ?`).bind(id).all()).results).toEqual([]);
    }
    expect((await get("/_gateway/account", cookie, GATEWAY)).headers.get("location")).toBe("/_gateway/login");
  });

  it("アプリが消せなければ、利用者も残し、ログインしたままやり直せる", async () => {
    await person("stuck@example.com", "own");
    const cookie = await signIn("stuck@example.com");
    const res = await leave("stuck@example.com", cookie);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("もう一度お試しください");
    expect(await count("users")).toBe(2);
    expect((await get("/_gateway/account", cookie, GATEWAY)).status).toBe(200);
  });

  it("共有のスペースの人とオーナーは、自分では削除できない", async () => {
    await person("m@example.com", "shared");
    for (const email of ["m@example.com", OWNER.email]) {
      const cookie = await signIn(email);
      expect((await leave(email, cookie)).status).toBe(403);
      expect(await (await get("/_gateway/account", cookie, GATEWAY)).text()).not.toContain("アカウントの削除");
    }
    expect(await count("users")).toBe(2);
    expect(await erased()).toEqual([]);
  });

  it("別のサイトからの送信では消えない", async () => {
    await person("hana@example.com", "own");
    const res = await SELF.fetch(`https://${GATEWAY}/_gateway/account/delete`, { method: "POST", headers: { cookie: await signIn("hana@example.com"), origin: "https://evil.example" } });
    expect(res.status).toBe(403);
    expect(await count("users")).toBe(2);
  });
});

describe("オーナーがメンバー画面から削除する", () => {
  const remove = async (by: string, id: string) => post(`/_gateway/members/${id}/delete`, {}, await signIn(by), GATEWAY);

  it("自分のスペースを使う人は、アプリの中身も消える。共有のスペースの人では、アプリに何も頼まない", async () => {
    const own = await person("hana@example.com", "own");
    const shared = await person("m@example.com", "shared");
    expect((await remove(OWNER.email, shared)).status).toBe(200);
    expect(await erased()).toEqual([]);
    expect((await remove(OWNER.email, own)).status).toBe(200);
    expect(await erased()).toMatchObject([{ sub: own, space: "own" }]);
    expect(await count("users")).toBe(1);
  });

  it("アプリが消せなければ、利用者を残す", async () => {
    const id = await person("stuck@example.com", "own");
    const res = await remove(OWNER.email, id);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アプリのデータを削除できなかった");
    expect(await count("users")).toBe(2);
  });

  it("権限の無い人が頼んでも、アプリの中身は消えない", async () => {
    const id = await person("hana@example.com", "own");
    await person("m@example.com", "shared");
    await person("sora@example.com", "own");
    for (const email of ["m@example.com", "sora@example.com"]) expect((await remove(email, id)).status).toBe(403);
    expect(await removeMember(env as never, `https://${GATEWAY}`, { id: "someone", role: "member" }, id)).toEqual({ ok: false, reason: "forbidden" });
    expect(await erased()).toEqual([]);
  });
});

it("ブラウザから直接頼んでも、アプリには本人の情報が届かない", async () => {
  await person("hana@example.com", "own");
  const cookie = (await login("hana@example.com", PASSWORDS.get("hana@example.com")!, "d.apps.test"))!;
  const res = await SELF.fetch("https://d.apps.test/_shp/space", { method: "DELETE", headers: { cookie, "x-shp-identity": "forged" } });
  expect(res.status).toBe(401);
});
