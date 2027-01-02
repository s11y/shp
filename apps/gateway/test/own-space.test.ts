import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { verifyIdentity, type AppId } from "@shp/app-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { removeMember } from "../src/auth/erase.ts";
import { issueMember, listMembers, listOwnSpaceMembers, resetPassword, updateMember, type Actor } from "../src/auth/members.ts";
import type { AppRole } from "../src/domain/member.ts";
import { get, login, OWNER, post, resetDb, setupOwner, userId } from "./helpers";

const GATEWAY = "gateway.apps.test";
const ORIGIN = `https://${GATEWAY}`;
const EMAIL = "own@example.com";
const publicKey = () => JSON.parse(env.IDENTITY_PUBLIC_KEY) as JsonWebKey;

// The person signs in with a password here only because the tests have no other way in.
async function person(email: string, space: "shared" | "own", apps: Record<string, AppRole>) {
  const { password } = await issueMember(env, ORIGIN, { name: email, email, role: "member", apps });
  const id = await userId(email);
  await env.DB.prepare("UPDATE member_apps SET space = ? WHERE user_id = ?").bind(space, id).run();
  return { id, password: password! };
}

const everything = async (id: string) => ({
  user: await env.DB.prepare("SELECT name, email FROM users WHERE id = ?").bind(id).first(),
  role: await env.DB.prepare("SELECT role FROM members WHERE user_id = ?").bind(id).first(),
  apps: (await env.DB.prepare("SELECT app_id, role, space FROM member_apps WHERE user_id = ?").bind(id).all()).results,
  password: await env.DB.prepare("SELECT password FROM account WHERE user_id = ?").bind(id).first(),
  sessions: (await env.DB.prepare("SELECT id FROM session WHERE user_id = ?").bind(id).all()).results,
});

let owner: Actor;
beforeEach(async () => {
  await resetDb();
  await setupOwner();
  owner = { id: await userId(OWNER.email), role: "owner" };
});

describe("開けるアプリ", () => {
  // gamma takes members; delta takes them too, and people with a space of their own.
  const opened = async (email: string, password: string, host: string, app: string) => {
    const res = await get("/members/x", (await login(email, password, host))!, host);
    if (res.status !== 200) return res.status;
    const { headers } = (await res.json()) as { headers: Record<string, string> };
    const r = await verifyIdentity(headers["x-shp-identity"]!, { publicKeys: [publicKey()], audience: app as AppId });
    return r.ok && { role: r.identity.role, space: r.identity.space };
  };

  it.each([
    ["shared", "c.apps.test", "gamma", { role: "member", space: "shared" }],
    ["shared", "d.apps.test", "delta", { role: "member", space: "shared" }],
    ["own", "c.apps.test", "gamma", 403],
    ["own", "d.apps.test", "delta", { role: "member", space: "own" }],
  ] as const)("%s の人が %s を開く", async (space, host, app, expected) => {
    const { password } = await person(EMAIL, space, { [app]: "member" });
    expect(await opened(EMAIL, password, host, app)).toEqual(expected);
  });

  it("自分のスペースを使う人は、アプリの管理者にはならない", async () => {
    const { password } = await person(EMAIL, "own", { delta: "admin", alpha: "admin" });
    expect(await opened(EMAIL, password, "d.apps.test", "delta")).toEqual({ role: "member", space: "own" });
    expect((await get("/admin", (await login(EMAIL, password))!)).status).toBe(403);
  });

  it("オーナーは、どのアプリでも共有のスペースを開く", async () => {
    expect(await opened(OWNER.email, OWNER.password, "d.apps.test", "delta")).toEqual({ role: "owner", space: "shared" });
  });

  it("ダッシュボードにも、そこから開く先にも、開けるアプリだけが出る", async () => {
    const { password } = await person(EMAIL, "own", { gamma: "member", delta: "member" });
    const cookie = (await login(EMAIL, password, GATEWAY))!;
    const html = await (await get("/_gateway/", cookie, GATEWAY)).text();
    expect(html).toContain("https://d.apps.test/");
    expect(html).toContain("/_gateway/open/delta");
    expect(html).not.toContain("https://c.apps.test/");
    expect((await get("/_gateway/open/delta", cookie, GATEWAY)).status).toBe(303);
    expect((await get("/_gateway/open/gamma", cookie, GATEWAY)).status).toBe(403);
  });

  it("メンバー画面は開けない", async () => {
    const { password } = await person(EMAIL, "own", { delta: "member" });
    expect((await get("/_gateway/members", (await login(EMAIL, password, GATEWAY))!, GATEWAY)).status).toBe(403);
  });
});

describe("メンバー画面からの操作", () => {
  it("変更と再発行は断り、何も変えない。同じ役割のままの変更でも、共有に変わらない", async () => {
    const { id, password } = await person(EMAIL, "own", { delta: "member" });
    await login(EMAIL, password);
    const before = await everything(id);
    expect(before.sessions).toHaveLength(1);
    for (const role of ["member", "admin", "owner"] as const) {
      expect(await updateMember(env.DB, owner, id, { name: "x", email: "x@example.com", role, apps: { gamma: "admin", delta: "admin" } })).toEqual({ ok: false, reason: "ownSpace" });
    }
    expect(await resetPassword(env, ORIGIN, owner, id)).toEqual({ ok: false, reason: "ownSpace" });
    expect(await everything(id)).toEqual(before);
  });

  it("削除はできる", async () => {
    const { id } = await person(EMAIL, "own", { delta: "member" });
    expect(await removeMember(env as never, ORIGIN, owner, id)).toEqual({ ok: true });
    expect((await everything(id)).user).toBeNull();
  });

  it("フォームに何を足しても、付くのは共有のスペースだけ", async () => {
    const cookie = (await login(OWNER.email, OWNER.password, GATEWAY))!;
    const res = await post("/_gateway/members", { name: "n", email: EMAIL, role: "member", "app-delta": "member", space: "own", "space-delta": "own", "app-gamma": "own" }, cookie, GATEWAY);
    expect(res.status).toBe(200);
    expect((await everything(await userId(EMAIL))).apps).toEqual([{ app_id: "delta", role: "member", space: "shared" }]);
  });

  it("発行したメンバーとは分けて出し、編集と再発行は出さない", async () => {
    const shared = await person("shared@example.com", "shared", { delta: "member" });
    const own = await person(EMAIL, "own", { delta: "member" });
    const html = await (await get("/_gateway/members", (await login(OWNER.email, OWNER.password, GATEWAY))!, GATEWAY)).text();
    const [issued, rest] = html.split("自分のスペースを使う人（1）") as [string, string];
    expect(issued).toContain("メンバー一覧（2）");
    expect(issued).toContain("shared@example.com");
    expect(issued).not.toContain(EMAIL);
    expect(issued).toContain(`/_gateway/members/${shared.id}/update`);
    expect(rest).toContain(EMAIL);
    expect(rest).toContain("delta（自分のスペース）");
    expect(rest).toContain(`/_gateway/members/${own.id}/delete`);
    expect(rest).not.toMatch(/\/(update|reset)"/);
  });

  it("自分のスペースを使う人がいなければ、その欄を出さない", async () => {
    await person("shared@example.com", "shared", { delta: "member" });
    const html = await (await get("/_gateway/members", (await login(OWNER.email, OWNER.password, GATEWAY))!, GATEWAY)).text();
    expect(html).not.toContain("自分のスペース");
  });

  it("50 人ずつ、新しい順に出す", async () => {
    const people = Array.from({ length: 51 }, (_, i) => `p${i}`);
    await env.DB.batch(
      people.flatMap((id, i) => [
        env.DB.prepare("INSERT INTO users (id, name, email) VALUES (?1, ?1, ?1 || '@example.com')").bind(id),
        env.DB.prepare("INSERT INTO members (user_id, role, created_at) VALUES (?, 'member', ?)").bind(id, i),
        env.DB.prepare("INSERT INTO member_apps (user_id, app_id, role, space) VALUES (?, 'delta', 'member', 'own')").bind(id),
      ]),
    );
    const names = async (page: number) => (await listOwnSpaceMembers(env.DB, page)).members.map(({ name }) => name);
    expect(await names(1)).toEqual(people.slice(1).reverse());
    expect(await names(2)).toEqual(["p0"]);
    expect((await listMembers(env.DB)).map(({ email }) => email)).toEqual([OWNER.email]);

    const cookie = (await login(OWNER.email, OWNER.password, GATEWAY))!;
    const screen = async (query: string) => (await get(`/_gateway/members${query}`, cookie, GATEWAY)).text();
    expect(await screen("")).toContain('href="/_gateway/members?own=2"');
    for (const query of ["?own=2", "?own=99"]) expect(await screen(query)).toContain("p0@example.com");
    for (const query of ["?own=0", "?own=-1", "?own=x", "?own=1.5"]) expect(await screen(query)).toContain("p50@example.com");
  });
});

describe("アカウント画面", () => {
  let id: string;
  let cookie: string;
  beforeEach(async () => {
    const own = await person(EMAIL, "own", { delta: "member" });
    id = own.id;
    cookie = (await login(EMAIL, own.password, GATEWAY))!;
  });

  it("メールアドレスとパスワードの欄を出さず、名前は変えられる", async () => {
    const html = await (await get("/_gateway/account", cookie, GATEWAY)).text();
    expect(html).toContain('name="name"');
    expect(html).not.toContain('name="email"');
    expect(html).not.toContain('type="password"');
    const res = await post("/_gateway/account/profile", { name: "新しい名前" }, cookie, GATEWAY);
    expect(res.status).toBe(200);
    expect((await everything(id)).user).toEqual({ name: "新しい名前", email: EMAIL });
  });

  it("送られてきても断り、何も変えない", async () => {
    const before = await everything(id);
    expect((await post("/_gateway/account/profile", { name: "x", email: "victim@example.com" }, cookie, GATEWAY)).status).toBe(403);
    expect((await post("/_gateway/account/password", { currentPassword: "a", newPassword: "brand-new-pass-1", confirmPassword: "brand-new-pass-1" }, cookie, GATEWAY)).status).toBe(403);
    for (const [path, body] of [["change-email", { newEmail: "victim@example.com" }], ["update-user", { email: "victim@example.com" }]] as const) {
      const res = await SELF.fetch(`${ORIGIN}/_gateway/api/auth/${path}`, { method: "POST", headers: { cookie, origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
      expect(res.ok).toBe(false);
    }
    expect(await everything(id)).toEqual(before);
  });
});

it("0006 の移行で、今いるメンバーはみな共有のスペースになる", async () => {
  const { id } = await person("m@example.com", "shared", { gamma: "member", delta: "admin" });
  await env.DB.prepare("ALTER TABLE member_apps DROP COLUMN space").run();
  for (const query of env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0006"))!.queries) await env.DB.prepare(query).run();
  expect((await everything(id)).apps).toEqual([
    { app_id: "delta", role: "admin", space: "shared" },
    { app_id: "gamma", role: "member", space: "shared" },
  ]);
});
