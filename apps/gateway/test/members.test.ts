import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteMember, generatePassword, issueMember, resetPassword, updateMember, type MemberInput } from "../src/auth/members.ts";
import { get, login, OWNER, ownerCount, resetDb, setupOwner, userId } from "./helpers";

const ORIGIN = "https://a.apps.test";
const issue = (input: MemberInput) => issueMember(env, ORIGIN, input);
const member = (email: string, role: MemberInput["role"] = "member"): MemberInput => ({ name: email, email, role });

let ownerId = "";

beforeEach(async () => {
  await resetDb();
  await setupOwner();
  ownerId = await userId(OWNER.email);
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
    expect(await deleteMember(env.DB, ownerId, ownerId)).toEqual({ ok: false, reason: "self" });
    expect(await ownerCount()).toBe(1);
  });

  it("唯一のオーナーは別の役割に変更できない", async () => {
    expect(await updateMember(env.DB, ownerId, { name: "A", email: OWNER.email, role: "admin" })).toEqual({ ok: false, reason: "lastOwner" });
    expect(await ownerCount()).toBe(1);
  });

  it("2 人のオーナーを同時に降格しても、オーナーは 1 人以上残る", async () => {
    await issue(member("second@example.com", "owner"));
    const second = await userId("second@example.com");
    await Promise.all([
      updateMember(env.DB, second, { name: "B", email: "second@example.com", role: "admin" }),
      updateMember(env.DB, ownerId, { name: "A", email: OWNER.email, role: "admin" }),
    ]);
    expect(await ownerCount()).toBe(1);
  });

  it("2 人のオーナーが互いを同時に削除しても、オーナーは 1 人以上残る", async () => {
    await issue(member("second@example.com", "owner"));
    const second = await userId("second@example.com");
    await Promise.all([deleteMember(env.DB, ownerId, second), deleteMember(env.DB, second, ownerId)]);
    expect(await ownerCount()).toBe(1);
  });
});

describe("編集・再発行・削除", () => {
  it("名前・メール・役割を変更でき、重複メールは拒否される", async () => {
    await issue(member("ed@example.com"));
    await issue(member("other@example.com"));
    const id = await userId("ed@example.com");
    expect(await updateMember(env.DB, id, { name: "Ed2", email: "ed2@example.com", role: "admin" })).toEqual({ ok: true });
    const row = await env.DB.prepare("SELECT u.name, u.email, m.role FROM users u JOIN members m ON m.user_id = u.id WHERE u.id = ?").bind(id).first();
    expect(row).toEqual({ name: "Ed2", email: "ed2@example.com", role: "admin" });
    expect(await updateMember(env.DB, id, { name: "Ed2", email: "other@example.com", role: "member" })).toEqual({ ok: false, reason: "duplicateEmail" });
  });

  it("パスワード再発行で古いパスワードと古いセッションが無効になる", async () => {
    const old = (await issue(member("ed@example.com"))).password!;
    const oldCookie = (await login("ed@example.com", old))!;
    expect((await get("/_gateway/login", oldCookie)).headers.get("location")).toBe("/");
    const r = await resetPassword(env, ORIGIN, ownerId, await userId("ed@example.com"));
    expect(r.ok && r.password).not.toBe(old);
    expect(await login("ed@example.com", old)).toBeNull();
    expect((await get("/_gateway/login", oldCookie)).status).toBe(200);
    expect(await login("ed@example.com", r.password!)).not.toBeNull();
  });

  it("自分のパスワードは再発行できない", async () => {
    expect(await resetPassword(env, ORIGIN, ownerId, ownerId)).toEqual({ ok: false, reason: "self" });
  });

  it("削除するとログインできなくなり、関連行も消える", async () => {
    const password = (await issue(member("ed@example.com"))).password!;
    await login("ed@example.com", password);
    const id = await userId("ed@example.com");
    expect(await deleteMember(env.DB, ownerId, id)).toEqual({ ok: true });
    expect(await login("ed@example.com", password)).toBeNull();
    for (const table of ["account", "session", "members"]) {
      const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`).bind(id).first<{ n: number }>();
      expect(row!.n).toBe(0);
    }
  });

  it("存在しないユーザーは notFound", async () => {
    expect(await deleteMember(env.DB, ownerId, "nope")).toEqual({ ok: false, reason: "notFound" });
  });
});
