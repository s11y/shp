import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteMember, generatePassword, issueMember, resetPassword, updateMember, type Actor, type MemberInput } from "../src/auth/members.ts";
import { get, login, OWNER, ownerCount, resetDb, setupOwner, userId } from "./helpers";

const ORIGIN = "https://a.apps.test";
const issue = (input: MemberInput) => issueMember(env, ORIGIN, input);
const member = (email: string, role: MemberInput["role"] = "member", apps: MemberInput["apps"] = {}): MemberInput => ({ name: email, email, role, apps });

let ownerId = "";
let owner: Actor;

const grants = async (id: string) =>
  (await env.DB.prepare("SELECT app_id, role FROM member_apps WHERE user_id = ? ORDER BY app_id").bind(id).all()).results;

beforeEach(async () => {
  await resetDb();
  await setupOwner();
  ownerId = await userId(OWNER.email);
  owner = { id: ownerId, role: "owner" };
});

describe("メンバーの追加", () => {
  it("パスワードは 16 文字の 1 回限りで、そのパスワードでログインできる", async () => {
    const r = await issue(member("m@example.com"));
    expect(r.ok && r.password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/);
    expect(await login("m@example.com", r.password!)).not.toBeNull();
  });

  it("パスワードは平文で保存されない", async () => {
    const r = await issue(member("m@example.com"));
    const rows = await env.DB.prepare("SELECT password FROM account").all<{ password: string }>();
    expect(rows.results.some((x) => x.password.includes(r.password!))).toBe(false);
  });

  it("同じメールアドレスは大文字小文字を問わず追加できない", async () => {
    await issue(member("m@example.com"));
    expect(await issue(member("M@EXAMPLE.COM"))).toEqual({ ok: false, reason: "duplicateEmail" });
  });

  it("generatePassword は毎回違う", () => {
    expect(generatePassword()).not.toBe(generatePassword());
  });
});

describe("最後のオーナー", () => {
  it("唯一のオーナーは自分を削除できない", async () => {
    expect(await deleteMember(env.DB, owner, ownerId)).toEqual({ ok: false, reason: "self" });
    expect(await ownerCount()).toBe(1);
  });

  it("唯一のオーナーは別の役割に変更できない", async () => {
    expect(await updateMember(env.DB, owner, ownerId, { name: "A", email: OWNER.email, role: "admin", apps: {} })).toEqual({ ok: false, reason: "lastOwner" });
    expect(await ownerCount()).toBe(1);
  });

  it("2 人のオーナーを同時に降格しても、オーナーは 1 人以上残る", async () => {
    await issue(member("second@example.com", "owner"));
    const second = await userId("second@example.com");
    await Promise.all([
      updateMember(env.DB, owner, second, { name: "B", email: "second@example.com", role: "admin", apps: {} }),
      updateMember(env.DB, owner, ownerId, { name: "A", email: OWNER.email, role: "admin", apps: {} }),
    ]);
    expect(await ownerCount()).toBe(1);
  });

  it("2 人のオーナーが互いを同時に削除しても、オーナーは 1 人以上残る", async () => {
    await issue(member("second@example.com", "owner"));
    const second = await userId("second@example.com");
    await Promise.all([deleteMember(env.DB, owner, second), deleteMember(env.DB, { id: second, role: "owner" }, ownerId)]);
    expect(await ownerCount()).toBe(1);
  });
});

describe("編集・再発行・削除", () => {
  it("名前・メール・役割を変更でき、重複メールは拒否される", async () => {
    await issue(member("ed@example.com"));
    await issue(member("other@example.com"));
    const id = await userId("ed@example.com");
    expect(await updateMember(env.DB, owner, id, { name: "Ed2", email: "ed2@example.com", role: "admin", apps: {} })).toEqual({ ok: true });
    const row = await env.DB.prepare("SELECT u.name, u.email, m.role FROM users u JOIN members m ON m.user_id = u.id WHERE u.id = ?").bind(id).first();
    expect(row).toEqual({ name: "Ed2", email: "ed2@example.com", role: "admin" });
    expect(await updateMember(env.DB, owner, id, { name: "Ed2", email: "other@example.com", role: "member", apps: {} })).toEqual({ ok: false, reason: "duplicateEmail" });
  });

  it("パスワード再発行で古いパスワードと古いセッションが無効になる", async () => {
    const old = (await issue(member("ed@example.com"))).password!;
    const oldCookie = (await login("ed@example.com", old))!;
    expect((await get("/_gateway/login", oldCookie)).headers.get("location")).toBe("/");
    const r = await resetPassword(env, ORIGIN, owner, await userId("ed@example.com"));
    expect(r.ok && r.password).not.toBe(old);
    expect(await login("ed@example.com", old)).toBeNull();
    expect((await get("/_gateway/login", oldCookie)).status).toBe(200);
    expect(await login("ed@example.com", r.password!)).not.toBeNull();
  });

  it("自分のパスワードは再発行できない", async () => {
    expect(await resetPassword(env, ORIGIN, owner, ownerId)).toEqual({ ok: false, reason: "self" });
  });

  it("削除するとログインできなくなり、関連行も消える", async () => {
    const password = (await issue(member("ed@example.com"))).password!;
    await login("ed@example.com", password);
    const id = await userId("ed@example.com");
    expect(await deleteMember(env.DB, owner, id)).toEqual({ ok: true });
    expect(await login("ed@example.com", password)).toBeNull();
    for (const table of ["account", "session", "members"]) {
      const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`).bind(id).first<{ n: number }>();
      expect(row!.n).toBe(0);
    }
  });

  it("存在しないユーザーは notFound", async () => {
    expect(await deleteMember(env.DB, owner, "nope")).toEqual({ ok: false, reason: "notFound" });
  });
});

describe("使えるアプリ", () => {
  it("追加と変更で、選んだアプリと役割だけが残る（入っていないアプリは無視する）", async () => {
    await issue(member("m@example.com", "member", { gamma: "member", nope: "admin" }));
    const id = await userId("m@example.com");
    expect(await grants(id)).toEqual([{ app_id: "gamma", role: "member" }]);
    expect(await updateMember(env.DB, owner, id, member("m@example.com", "member", { alpha: "admin" }))).toEqual({ ok: true });
    expect(await grants(id)).toEqual([{ app_id: "alpha", role: "admin" }]);
  });

  it("メールの重複で変更に失敗したら、使えるアプリも変わらない", async () => {
    await issue(member("m@example.com", "member", { gamma: "member" }));
    const id = await userId("m@example.com");
    expect((await updateMember(env.DB, owner, id, member(OWNER.email))).ok).toBe(false);
    expect(await grants(id)).toEqual([{ app_id: "gamma", role: "member" }]);
  });
});

describe("管理者が扱える相手", () => {
  it("オーナーとほかの管理者は、変更・再発行・削除のどれもできず、何も変わらない", async () => {
    await issue(member("ad@example.com", "admin"));
    const other = (await issue(member("other@example.com", "admin", { gamma: "member" }))).password!;
    const admin: Actor = { id: await userId("ad@example.com"), role: "admin" };
    const forbidden = { ok: false, reason: "forbidden" };
    for (const id of [ownerId, await userId("other@example.com")]) {
      expect(await updateMember(env.DB, admin, id, member("taken@example.com"))).toEqual(forbidden);
      expect(await resetPassword(env, ORIGIN, admin, id)).toEqual(forbidden);
      expect(await deleteMember(env.DB, admin, id)).toEqual(forbidden);
    }
    expect(await login(OWNER.email, OWNER.password)).not.toBeNull();
    expect(await login("other@example.com", other)).not.toBeNull();
    expect(await grants(await userId("other@example.com"))).toEqual([{ app_id: "gamma", role: "member" }]);
    expect(await ownerCount()).toBe(1);
  });
});

it("0004 の移行で、すでにいるメンバーは、メンバーが使えたアプリを使い続けられる", async () => {
  await issue(member("m@example.com"));
  await issue(member("ad@example.com", "admin"));
  const backfill = env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0004"))!.queries.at(-1)!;
  await env.DB.prepare(backfill).run();
  const { results } = await env.DB.prepare("SELECT user_id, app_id, role FROM member_apps ORDER BY app_id").all();
  const user_id = await userId("m@example.com");
  expect(results).toEqual(["delta", "gamma"].map((app_id) => ({ user_id, app_id, role: "member" })));
});
