import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import type { Context } from "hono";
import { createAuth } from "../auth/auth.ts";
import { leave, removeMember } from "../auth/erase.ts";
import { actorOf, issueMember, listMembers, listOwnSpaceMembers, resetPassword, updateMember, updateOwnProfile, type MemberInput, type MemberResult } from "../auth/members.ts";
import { issueHandoff } from "../auth/handoff.ts";
import { getSession, type Operator } from "../auth/session.ts";
import { googleClient } from "../auth/signup.ts";
import { appHosts, apps } from "../db/schema.ts";
import { parseManifest } from "@shp/app-sdk";
import { appAccess, hasOwnSpace, isAppRole, MANAGES, managesMembers, NAME_MAX, type AppRole, type MemberRole } from "../domain/member.ts";
import { renderPage } from "../document.tsx";
import type { RouteEnv } from "../env.ts";
import { EMAIL, field, sameOrigin } from "../form.ts";
import { AccountDeletedPage } from "../pages.tsx";
import { AccountPage, DashboardPage, MembersPage, type AccountState, type GrantableApp, type InstalledApp, type MemberDraft, type MembersResult } from "./views.tsx";

type Ctx = Context<RouteEnv>;

const originOf = (c: Ctx) => new URL(c.req.url).origin;

// These screens live on the gateway's host. Opened on an app's host, the browser goes there and takes its sign-in along.
async function toGatewayHost(c: Ctx, appId: string, gatewayHost: string): Promise<Response> {
  const target = new URL(c.req.url);
  target.hostname = gatewayHost;
  target.search = "";
  const session = await getSession(createAuth(c.env, originOf(c)), c.env.DB, c.req.raw.headers);
  if (session?.membership) {
    const token = await issueHandoff(c.env.DB, { userId: session.id, appId, hostname: gatewayHost.toLowerCase() });
    target.search = new URLSearchParams({ token, next: target.pathname }).toString();
    target.pathname = "/_gateway/sso";
  }
  c.header("cache-control", "no-store");
  return c.redirect(target.href, 303);
}

// An operator, or the response that stops the request: the gateway's host, sign-in redirect / 401, then 403.
async function authorize(c: Ctx, allowed: (role: MemberRole) => boolean = () => true): Promise<Operator | Response> {
  const get = c.req.method === "GET";
  const appId = c.get("appId");
  if (appId !== null && c.env.GATEWAY_HOST) return get ? toGatewayHost(c, appId, c.env.GATEWAY_HOST) : c.text("Not found", 404);
  if (!get && !sameOrigin(c.req.header("origin"), originOf(c))) return c.text("Forbidden", 403);
  const session = await getSession(createAuth(c.env, originOf(c)), c.env.DB, c.req.raw.headers);
  if (!session) return get ? c.redirect("/_gateway/login") : c.text("Unauthorized", 401);
  const { membership } = session;
  if (!membership && get && googleClient(c.env)) return c.redirect("/_gateway/signup");
  if (!membership || !allowed(membership.role)) return c.text("Forbidden", 403);
  return { ...session, membership };
}

const APP_FIELD = "app-";

function parseMember(form: FormData, actor: MemberRole): { ok: true; value: MemberInput } | { ok: false; error: string; draft: MemberInput } {
  const name = field(form, "name").trim();
  const email = field(form, "email").trim();
  const roleRaw = field(form, "role");
  const role = MANAGES[actor].find((r) => r === roleRaw);
  // An app left out, or set to anything but a role, is one the member may not open.
  const apps: Record<string, AppRole> = {};
  for (const [key, value] of form) if (key.startsWith(APP_FIELD) && isAppRole(value)) apps[key.slice(APP_FIELD.length)] = value;
  const draft = { name, email, role: role ?? "member", apps };
  if (name.length < 1 || name.length > NAME_MAX) return { ok: false, error: `名前は 1 文字以上 ${NAME_MAX} 文字以内で入力してください`, draft };
  if (!EMAIL.test(email)) return { ok: false, error: "メールアドレスの形式で入力してください", draft };
  if (!role) return { ok: false, error: "役割を選んでください", draft };
  return { ok: true, value: draft };
}

const FAILURES: Record<Extract<MemberResult, { ok: false }>["reason"], string> = {
  duplicateEmail: "このメールアドレスはすでに使われています",
  lastOwner: "最後のオーナーは変更・削除できません",
  notFound: "メンバーが見つかりません。画面を読み込み直してください",
  self: "自分自身には使えない操作です",
  forbidden: "このメンバーを変更する権限がありません",
  ownSpace: "自分のスペースを使う人の情報とパスワードは、ここでは変えられません",
  appFailed: "アプリのデータを削除できなかったため、アカウントも残しています。時間をおいて、もう一度お試しください",
};

export const adminRoutes = new Hono<RouteEnv>();

adminRoutes.get("/", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  const db = drizzle(c.env.DB);
  const [appRows, hostRows] = await Promise.all([
    db.select({ id: apps.id, name: apps.name, version: apps.version, manifest: apps.manifest }).from(apps).orderBy(apps.name).all(),
    db.select().from(appHosts).orderBy(appHosts.publicOnly, appHosts.kind, appHosts.hostname).all(),
  ]);
  const base = new URL(c.req.url);
  const visible = appRows
    .map(({ manifest, ...app }) => ({ ...app, manifest: parseManifest(JSON.parse(manifest)) }))
    .filter(({ manifest }) => operator.membership.role !== "member" || appAccess(manifest, operator.membership));
  const installed: InstalledApp[] = visible.map(({ manifest, ...app }) => ({
    ...app,
    openAdmin: manifest.admin !== undefined && appAccess(manifest, operator.membership) !== null,
    hosts: hostRows
      .filter((h) => h.appId === app.id)
      .map((h) => {
        const url = new URL("/", base);
        url.hostname = h.hostname;
        return { hostname: h.hostname, url: url.href };
      }),
  }));
  return c.html(renderPage(c, <DashboardPage operator={operator} apps={installed} />));
});

async function membersPage(c: Ctx, operator: Operator, extra: { result?: MembersResult; draft?: MemberDraft } = {}, status: 200 | 422 = 200) {
  const [members, own, appRows] = await Promise.all([
    listMembers(c.env.DB),
    listOwnSpaceMembers(c.env.DB, Math.trunc(Number(c.req.query("own"))) || 1),
    drizzle(c.env.DB).select({ manifest: apps.manifest }).from(apps).orderBy(apps.name).all(),
  ]);
  const grantable: GrantableApp[] = appRows.map(({ manifest }) => parseManifest(JSON.parse(manifest)));
  return c.html(renderPage(c, <MembersPage operator={operator} members={members} own={own} apps={grantable} {...extra} />), status);
}

adminRoutes.get("/members", async (c) => {
  const operator = await authorize(c, managesMembers);
  if (operator instanceof Response) return operator;
  return membersPage(c, operator);
});

adminRoutes.post("/members", async (c) => {
  const operator = await authorize(c, managesMembers);
  if (operator instanceof Response) return operator;
  const parsed = parseMember(await c.req.formData(), operator.membership.role);
  if (!parsed.ok) return membersPage(c, operator, { result: { kind: "error", text: parsed.error }, draft: parsed.draft }, 422);
  const result = await issueMember(c.env, originOf(c), parsed.value);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] }, draft: parsed.value }, 422);
  return membersPage(c, operator, {
    result: { kind: "issued", text: "メンバーを追加しました", name: parsed.value.name, email: parsed.value.email.toLowerCase(), password: result.password! },
  });
});

adminRoutes.post("/members/:id/update", async (c) => {
  const operator = await authorize(c, managesMembers);
  if (operator instanceof Response) return operator;
  const id = c.req.param("id");
  const parsed = parseMember(await c.req.formData(), operator.membership.role);
  if (!parsed.ok) return membersPage(c, operator, { result: { kind: "error", text: parsed.error }, draft: { ...parsed.draft, target: id } }, 422);
  const result = await updateMember(c.env.DB, actorOf(operator), id, parsed.value);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] }, draft: { ...parsed.value, target: id } }, 422);
  return membersPage(c, operator, { result: { kind: "notice", text: "メンバーを更新しました" } });
});

adminRoutes.post("/members/:id/reset", async (c) => {
  const operator = await authorize(c, managesMembers);
  if (operator instanceof Response) return operator;
  const id = c.req.param("id");
  const result = await resetPassword(c.env, originOf(c), actorOf(operator), id);
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] } }, 422);
  const member = (await listMembers(c.env.DB)).find((m) => m.id === id)!;
  return membersPage(c, operator, {
    result: { kind: "issued", text: "パスワードを再発行しました", name: member.name, email: member.email, password: result.password! },
  });
});

adminRoutes.post("/members/:id/delete", async (c) => {
  const operator = await authorize(c, managesMembers);
  if (operator instanceof Response) return operator;
  const result = await removeMember(c.env, originOf(c), actorOf(operator), c.req.param("id"));
  if (!result.ok) return membersPage(c, operator, { result: { kind: "error", text: FAILURES[result.reason] } }, 422);
  return membersPage(c, operator, { result: { kind: "notice", text: "メンバーを削除しました" } });
});

adminRoutes.get("/account", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  return c.html(renderPage(c, <AccountPage operator={operator} state={{ passwordChanged: c.req.query("passwordChanged") !== undefined }} />));
});

adminRoutes.post("/account/profile", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  const form = await c.req.formData();
  const name = field(form, "name").trim();
  // Someone who could take another person's address could keep that person from signing in.
  if (hasOwnSpace(operator.membership) && form.has("email")) return c.text("Forbidden", 403);
  const email = hasOwnSpace(operator.membership) ? operator.email : field(form, "email").trim();
  const fail = (error: string) => c.html(renderPage(c, <AccountPage operator={operator} state={{ profile: { name, email, error } }} />), 422);
  if (name.length < 1 || name.length > NAME_MAX) return fail(`名前は 1 文字以上 ${NAME_MAX} 文字以内で入力してください`);
  if (!EMAIL.test(email)) return fail("メールアドレスの形式で入力してください");
  const result = await updateOwnProfile(c.env.DB, operator.id, { name, email });
  if (!result.ok) return fail(FAILURES[result.reason]);
  return c.html(renderPage(c, <AccountPage operator={{ ...operator, name, email: email.toLowerCase() }} state={{ profile: { name, email: email.toLowerCase(), saved: true } }} />));
});

adminRoutes.post("/account/delete", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  // Anyone else belongs to those who manage the members.
  if (!hasOwnSpace(operator.membership)) return c.text("Forbidden", 403);
  const result = await leave(c.env, originOf(c), operator.id);
  if (!result.ok) return c.html(renderPage(c, <AccountPage operator={operator} state={{ deleteError: FAILURES[result.reason] }} />), 422);
  // The session went with the person. This clears its cookie.
  const signedOut = await createAuth(c.env, originOf(c)).api.signOut({ headers: c.req.raw.headers, asResponse: true });
  const page = await c.html(renderPage(c, <AccountDeletedPage />));
  for (const cookie of signedOut.headers.getSetCookie()) page.headers.append("set-cookie", cookie);
  return page;
});

adminRoutes.post("/account/password", async (c) => {
  const operator = await authorize(c);
  if (operator instanceof Response) return operator;
  if (hasOwnSpace(operator.membership)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const currentPassword = field(form, "currentPassword");
  const newPassword = field(form, "newPassword");
  const confirmPassword = field(form, "confirmPassword");
  const fail = (f: "currentPassword" | "newPassword" | "confirmPassword", message: string) =>
    c.html(renderPage(c, <AccountPage operator={operator} state={{ passwordError: { field: f, message } }} />), 422);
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
