import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import type { Context } from "hono";
import { createAuth } from "../auth/auth.ts";
import { deleteMember, issueMember, listMembers, resetPassword, updateMember, updateOwnProfile, type MemberResult } from "../auth/members.ts";
import { getSession, type Operator } from "../auth/session.ts";
import { appHosts, apps } from "../db/schema.ts";
import { parseManifest, type AppManifest } from "@shp/app-sdk";
import { can, canAccess, isMemberRole, type MemberRole, type Permission } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";
import { EMAIL, field, sameOrigin } from "../form.ts";
import { AccountPage, DashboardPage, MembersPage, type AccountState, type InstalledApp, type MembersResult } from "./views.tsx";

type Ctx = Context<{ Bindings: GatewayEnv }>;

const originOf = (c: Ctx) => new URL(c.req.url).origin;

// An operator, or the response that stops the request: sign-in redirect / 401, then 403.
async function authorize(c: Ctx, permission?: Permission): Promise<Operator | Response> {
  const get = c.req.method === "GET";
  if (!get && !sameOrigin(c.req.header("origin"), originOf(c))) return c.text("Forbidden", 403);
  const session = await getSession(createAuth(c.env, originOf(c)), c.env.DB, c.req.raw.headers);
  if (!session) return get ? c.redirect("/_gateway/login") : c.text("Unauthorized", 401);
  if (!session.role || (permission && !can(session.role, permission))) return c.text("Forbidden", 403);
  return { ...session, role: session.role };
}

const canOpenAdmin = (m: AppManifest, role: MemberRole) => m.admin !== undefined && canAccess(m.access, role);

const NAME_MAX = 60;

function parseMember(form: FormData): { ok: true; value: { name: string; email: string; role: MemberRole } } | { ok: false; error: string; draft: { name: string; email: string; role: MemberRole } } {
  const name = field(form, "name").trim();
  const email = field(form, "email").trim();
  const roleRaw = field(form, "role");
  const role: MemberRole = isMemberRole(roleRaw) ? roleRaw : "member";
  const draft = { name, email, role };
  if (name.length < 1 || name.length > NAME_MAX) return { ok: false, error: `名前は 1 文字以上 ${NAME_MAX} 文字以内で入力してください`, draft };
  if (!EMAIL.test(email)) return { ok: false, error: "メールアドレスの形式で入力してください", draft };
  if (!isMemberRole(roleRaw)) return { ok: false, error: "役割を選んでください", draft };
  return { ok: true, value: draft };
}

const FAILURES: Record<Extract<MemberResult, { ok: false }>["reason"], string> = {
  duplicateEmail: "このメールアドレスはすでに使われています",
  lastOwner: "最後のオーナーは変更・削除できません",
  notFound: "メンバーが見つかりません。画面を読み込み直してください",
  self: "自分自身には使えない操作です",
};

export const adminRoutes = new Hono<{ Bindings: GatewayEnv }>();

adminRoutes.get("/", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  const db = drizzle(c.env.DB);
  const [appRows, hostRows] = await Promise.all([
    db.select({ id: apps.id, name: apps.name, version: apps.version, manifest: apps.manifest }).from(apps).orderBy(apps.name).all(),
    db.select().from(appHosts).orderBy(appHosts.kind, appHosts.hostname).all(),
  ]);
  const base = new URL(c.req.url);
  const installed: InstalledApp[] = appRows.map(({ manifest, ...app }) => ({
    ...app,
    openAdmin: canOpenAdmin(parseManifest(JSON.parse(manifest)), operator.role),
    hosts: hostRows
      .filter((h) => h.appId === app.id)
      .map((h) => {
        const url = new URL("/", base);
        url.hostname = h.hostname;
        return { hostname: h.hostname, url: url.href };
      }),
  }));
  return c.html(<DashboardPage operator={operator} apps={installed} />);
});

async function membersPage(c: Ctx, operator: Operator, extra: { result?: MembersResult; draft?: { name: string; email: string; role: MemberRole; target?: string } } = {}, status: 200 | 422 = 200) {
  return c.html(<MembersPage operator={operator} members={await listMembers(c.env.DB)} canManage={can(operator.role, "manageMembers")} {...extra} />, status);
}

adminRoutes.get("/members", async (c) => {
  const operator = await authorize(c, "viewMembers");
  if (operator instanceof Response) return operator;
  return membersPage(c, operator);
});

adminRoutes.post("/members", async (c) => {
  const operator = await authorize(c, "manageMembers");
  if (operator instanceof Response) return operator;
  const parsed = parseMember(await c.req.formData());
  if (!parsed.ok) return membersPage(c, operator, { result: { kind: "error", text: parsed.error }, draft: parsed.draft }, 422);
  const result = await issueMember(c.env, originOf(c), parsed.value);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] }, draft: parsed.value }, 422);
  return membersPage(c, operator, {
    result: { kind: "issued", text: "メンバーを追加しました", name: parsed.value.name, email: parsed.value.email.toLowerCase(), password: result.password! },
  });
});

adminRoutes.post("/members/:id/update", async (c) => {
  const operator = await authorize(c, "manageMembers");
  if (operator instanceof Response) return operator;
  const id = c.req.param("id");
  const parsed = parseMember(await c.req.formData());
  if (!parsed.ok) return membersPage(c, operator, { result: { kind: "error", text: parsed.error }, draft: { ...parsed.draft, target: id } }, 422);
  const result = await updateMember(c.env.DB, id, parsed.value);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] }, draft: { ...parsed.value, target: id } }, 422);
  return membersPage(c, operator, { result: { kind: "notice", text: "メンバーを更新しました" } });
});

adminRoutes.post("/members/:id/reset", async (c) => {
  const operator = await authorize(c, "manageMembers");
  if (operator instanceof Response) return operator;
  const id = c.req.param("id");
  const result = await resetPassword(c.env, originOf(c), operator.id, id);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] } }, 422);
  const member = (await listMembers(c.env.DB)).find((m) => m.id === id)!;
  return membersPage(c, operator, {
    result: { kind: "issued", text: "パスワードを再発行しました", name: member.name, email: member.email, password: result.password! },
  });
});

adminRoutes.post("/members/:id/delete", async (c) => {
  const operator = await authorize(c, "manageMembers");
  if (operator instanceof Response) return operator;
  const result = await deleteMember(c.env.DB, operator.id, c.req.param("id"));
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] } }, 422);
  return membersPage(c, operator, { result: { kind: "notice", text: "メンバーを削除しました" } });
});

adminRoutes.get("/account", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  return c.html(<AccountPage operator={operator} state={{ passwordChanged: c.req.query("passwordChanged") !== undefined }} />);
});

adminRoutes.post("/account/profile", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  const form = await c.req.formData();
  const name = field(form, "name").trim();
  const email = field(form, "email").trim();
  const fail = (error: string) => c.html(<AccountPage operator={operator} state={{ profile: { name, email, error } }} />, 422);
  if (name.length < 1 || name.length > NAME_MAX) return fail(`名前は 1 文字以上 ${NAME_MAX} 文字以内で入力してください`);
  if (!EMAIL.test(email)) return fail("メールアドレスの形式で入力してください");
  const result = await updateOwnProfile(c.env.DB, operator.id, { name, email });
  if (!result.ok) return fail(FAILURES[result.reason]);
  return c.html(<AccountPage operator={{ ...operator, name, email: email.toLowerCase() }} state={{ profile: { name, email: email.toLowerCase(), saved: true } }} />);
});

adminRoutes.post("/account/password", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  const form = await c.req.formData();
  const currentPassword = field(form, "currentPassword");
  const newPassword = field(form, "newPassword");
  const confirmPassword = field(form, "confirmPassword");
  const fail = (f: "currentPassword" | "newPassword" | "confirmPassword", message: string) =>
    c.html(<AccountPage operator={operator} state={{ passwordError: { field: f, message } }} />, 422);
  if (!currentPassword) return fail("currentPassword", "現在のパスワードを入力してください");
  if (newPassword.length < 8 || newPassword.length > 128) return fail("newPassword", "新しいパスワードは 8 文字以上 128 文字以内で入力してください");
  if (newPassword !== confirmPassword) return fail("confirmPassword", "新しいパスワードが一致しません");
  const res = await createAuth(c.env, originOf(c)).api.changePassword({
    body: { currentPassword, newPassword, revokeOtherSessions: true },
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!res.ok) return fail("currentPassword", "現在のパスワードが正しくありません");
  const headers = new Headers({ location: "/_gateway/account?passwordChanged" });
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
});
