import type { AppManifest } from "@shp/app-sdk";
import type { Member, MemberInput } from "../auth/members.ts";
import type { Operator } from "../auth/session.ts";
import { appRole, MANAGES, ROLE_LABELS, type MemberRole } from "../domain/member.ts";
import { PasswordInput } from "../password-input.tsx";
import { AdminLayout } from "./layout.tsx";

export type InstalledApp = { id: string; name: string; version: string; hosts: { hostname: string; url: string }[]; openAdmin: boolean };

export function DashboardPage(props: { operator: Operator; apps: InstalledApp[] }) {
  return (
    <AdminLayout title="ダッシュボード" section="dashboard" operator={props.operator}>
      <div class="page">
        <h1>ダッシュボード</h1>
        <section class="card" aria-labelledby="apps-heading">
          <h2 id="apps-heading">インストール済みのアプリ（{props.apps.length}）</h2>
          {props.apps.length === 0 ? (
            props.operator.membership.role === "member" ? (
              <p class="muted">使えるアプリはまだありません。管理者に追加してもらってください。</p>
            ) : (
              <p class="muted">アプリはまだありません。<code>shp install</code> で追加できます。</p>
            )
          ) : (
            <ul class="list">
              {props.apps.map((app) => (
                <li class="item">
                  <div class="grow">
                    <span class="title">{app.name}</span>
                    <span class="small muted">{app.id}</span>
                  </div>
                  <span class="badge">v{app.version}</span>
                  {app.openAdmin && (
                    <a class="btn sub" href={`/_gateway/open/${app.id}`}>管理画面を開く</a>
                  )}
                  <div class="links">
                    {app.hosts.map((host) => (
                      <a href={host.url}>{host.hostname}</a>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminLayout>
  );
}

export type GrantableApp = Pick<AppManifest, "id" | "name" | "access">;
/** What was typed when a change was refused. `target` is the member being edited; without it, a new one. */
export type MemberDraft = MemberInput & { target?: string };

export type MembersResult =
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  | { kind: "issued"; text: string; name: string; email: string; password: string };

function RoleSelect(props: { id: string; value: MemberRole; choices: readonly MemberRole[] }) {
  return (
    <div>
      <label for={props.id}>役割</label>
      <select id={props.id} name="role">
        {props.choices.map((role) => (
          <option value={role} selected={role === props.value}>{ROLE_LABELS[role]}</option>
        ))}
      </select>
    </div>
  );
}

function AppGrants(props: { prefix: string; apps: GrantableApp[]; value: MemberInput["apps"] }) {
  return (
    <fieldset class="only-member">
      <legend>使えるアプリ</legend>
      <div class="grants">
        {props.apps.map((app) => {
          const id = `${props.prefix}-app-${app.id}`;
          return (
            <div class="grant">
              <label for={id}>{app.name}</label>
              <select id={id} name={`app-${app.id}`}>
                <option value="">権限なし</option>
                {app.access === "members" ? <option value="member" selected={props.value[app.id] === "member"}>{ROLE_LABELS.member}</option> : null}
                <option value="admin" selected={props.value[app.id] === "admin"}>{ROLE_LABELS.admin}</option>
              </select>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function MemberFields(props: { prefix: string; choices: readonly MemberRole[]; apps: GrantableApp[]; member?: Member; draft?: MemberInput }) {
  const v: MemberInput = props.draft ?? props.member ?? { name: "", email: "", role: "member", apps: {} };
  return (
    <>
      <div>
        <label for={`${props.prefix}-name`}>名前</label>
        <input id={`${props.prefix}-name`} name="name" type="text" value={v.name} autocomplete="off" required />
      </div>
      <div>
        <label for={`${props.prefix}-email`}>メールアドレス</label>
        <input id={`${props.prefix}-email`} name="email" type="email" value={v.email} autocomplete="off" required />
      </div>
      <RoleSelect id={`${props.prefix}-role`} value={v.role} choices={props.choices} />
      <AppGrants prefix={props.prefix} apps={props.apps} value={v.apps} />
      <p class="small muted only-managers">オーナーと管理者は、すべてのアプリを管理できます。</p>
    </>
  );
}

// Stagekit's list icons, at the same size.
function Icon(props: { d: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
      <path d={props.d} />
    </svg>
  );
}
const PENCIL = "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z";
const PLUS = "M12 5v14M5 12h14";
const TRASH = "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5";

function Confirm(props: { action: string; label: string; icon?: string; title: string; body: string; submit: string; danger?: boolean }) {
  return (
    <details>
      <summary class={`btn sub${props.icon ? " icon" : ""}${props.danger ? " warn" : ""}`} aria-label={props.label} title={props.icon && props.label}>
        {props.icon ? <Icon d={props.icon} /> : props.label}
      </summary>
      <form class="panel" method="post" action={props.action}>
        <strong>{props.title}</strong>
        <p>{props.body}</p>
        <div class="row">
          <button type="submit" class={props.danger ? "btn danger" : "btn"}>{props.submit}</button>
        </div>
      </form>
    </details>
  );
}

function IssuedPanel(props: { result: Extract<MembersResult, { kind: "issued" }> }) {
  const r = props.result;
  return (
    <section class="card strong" aria-labelledby="issued-heading" role="status">
      <h2 id="issued-heading">{r.name} さんのパスワード</h2>
      <p>{r.text}</p>
      <p>このパスワードは今だけ表示されます。この画面を閉じると二度と見られないので、ご本人に直接伝えてください。ログイン後は「アカウント」から変更してもらえます。</p>
      <dl>
        <dt>メール</dt>
        <dd>{r.email}</dd>
        <dt>パスワード</dt>
        <dd><code>{r.password}</code></dd>
      </dl>
    </section>
  );
}

function appSummary(member: Member, apps: GrantableApp[]): string {
  const names = apps.flatMap((app) => {
    const role = appRole(app, member);
    return role ? [`${app.name}（${ROLE_LABELS[role]}）`] : [];
  });
  return names.join("、") || "使えるアプリなし";
}

export function MembersPage(props: {
  operator: Operator;
  members: Member[];
  apps: GrantableApp[];
  result?: MembersResult;
  draft?: MemberDraft;
}) {
  const { result, draft, apps } = props;
  const choices = MANAGES[props.operator.membership.role];
  return (
    <AdminLayout title="メンバー" section="members" operator={props.operator}>
      <div class="page">
        <h1>メンバー</h1>
        {result?.kind === "issued" ? <IssuedPanel result={result} /> : null}
        {result?.kind === "notice" ? <p class="notice" role="status">{result.text}</p> : null}
        {result?.kind === "error" ? <p class="error" role="alert">{result.text}</p> : null}

        <section class="card" aria-labelledby="list-heading">
          <details class="edit" open={draft && !draft.target ? true : undefined}>
            <summary class="member">
              <h2 id="list-heading" class="grow">メンバー一覧（{props.members.length}）</h2>
              <span class="btn sub icon when-closed" role="img" aria-label="メンバーを追加" title="メンバーを追加"><Icon d={PLUS} /></span>
              <span class="btn sub when-open">閉じる</span>
            </summary>
            <form class="stack adding" method="post" action="/_gateway/members" novalidate>
              <strong>メンバーを追加</strong>
              <MemberFields prefix="add" choices={choices} apps={apps} draft={draft && !draft.target ? draft : undefined} />
              {choices.includes("admin") ? null : <p class="small muted">オーナーと管理者の追加・変更・削除は、オーナーだけが行えます。</p>}
              <p class="small muted">初期パスワードは自動で作られ、追加後に 1 度だけ表示されます。</p>
              <div class="row">
                <button type="submit" class="btn">追加する</button>
              </div>
            </form>
          </details>
          <ul class="list">
            {props.members.map((member) => {
              const self = member.id === props.operator.id;
              const base = `/_gateway/members/${encodeURIComponent(member.id)}`;
              const about = (
                <>
                  <span class="grow">
                    <span class="title">
                      {member.name}
                      {self ? <span class="badge dark">自分</span> : null}
                    </span>
                    <span class="small muted break">{member.email}</span>
                    {member.role === "member" ? <span class="small muted">{appSummary(member, apps)}</span> : null}
                  </span>
                  <span class="badge">{ROLE_LABELS[member.role]}</span>
                </>
              );
              return (
                <li class="item">
                  {choices.includes(member.role) ? (
                    <details class="edit" open={draft?.target === member.id ? true : undefined}>
                      <summary class="member">
                        {about}
                        <span class="btn sub icon when-closed" role="img" aria-label="編集" title="編集"><Icon d={PENCIL} /></span>
                        <span class="btn sub when-open">閉じる</span>
                      </summary>
                      <form class="stack" method="post" action={`${base}/update`} novalidate>
                        <MemberFields prefix={`edit-${member.id}`} choices={choices} apps={apps} member={member} draft={draft?.target === member.id ? draft : undefined} />
                        <div class="row">
                          <button type="submit" class="btn">保存する</button>
                        </div>
                      </form>
                      {self ? null : (
                        <div class="acts">
                          <Confirm
                            action={`${base}/delete`}
                            label="削除"
                            icon={TRASH}
                            title="メンバーを削除しますか？"
                            body="すべてのアプリにログインできなくなり、元に戻せません。このメンバーがアプリで作ったもの（公開中のページなど）は残ります。"
                            submit="削除する"
                            danger
                          />
                          <Confirm
                            action={`${base}/reset`}
                            label="パスワード再発行"
                            title="パスワードを再発行しますか？"
                            body="今のパスワードと、このメンバーのログイン中の端末はすべて無効になります。"
                            submit="再発行する"
                          />
                        </div>
                      )}
                    </details>
                  ) : (
                    <div class="member">{about}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AdminLayout>
  );
}

export type AccountState = {
  profile?: { name: string; email: string; error?: string; saved?: boolean };
  passwordError?: { field: "currentPassword" | "newPassword" | "confirmPassword"; message: string };
  passwordChanged?: boolean;
};

function FieldError(props: { id: string; message?: string }) {
  return props.message ? <p id={props.id} class="small" style="color:#B42A16;margin-top:4px">{props.message}</p> : null;
}

function PasswordField(props: { name: "currentPassword" | "newPassword" | "confirmPassword"; label: string; autocomplete: string; error?: AccountState["passwordError"] }) {
  const message = props.error?.field === props.name ? props.error.message : undefined;
  return (
    <div>
      <label for={props.name}>{props.label}</label>
      <PasswordInput
        id={props.name}
        autocomplete={props.autocomplete}
        invalid={!!message}
        describedBy={message ? `${props.name}-error` : undefined}
      />
      <FieldError id={`${props.name}-error`} message={message} />
    </div>
  );
}

export function AccountPage(props: { operator: Operator; state: AccountState }) {
  const profile = props.state.profile ?? { name: props.operator.name, email: props.operator.email };
  return (
    <AdminLayout title="アカウント" section="account" operator={props.operator}>
      <div class="page narrow">
        <h1>アカウント</h1>
        <section class="card" aria-labelledby="profile-heading">
          <h2 id="profile-heading">名前とメールアドレス</h2>
          {profile.error ? <p class="error" role="alert">{profile.error}</p> : null}
          <form class="stack" method="post" action="/_gateway/account/profile" novalidate>
            <div>
              <label for="name">名前</label>
              <input id="name" name="name" type="text" value={profile.name} autocomplete="name" required />
            </div>
            <div>
              <label for="email">メールアドレス</label>
              <input id="email" name="email" type="email" value={profile.email} autocomplete="email" required />
            </div>
            <div class="row">
              <button type="submit" class="btn">保存する</button>
              {profile.saved ? <span role="status" class="notice">保存しました</span> : null}
            </div>
          </form>
        </section>
        <section class="card" aria-labelledby="password-heading">
          <h2 id="password-heading">パスワードの変更</h2>
          <form class="stack" method="post" action="/_gateway/account/password" novalidate>
            <PasswordField name="currentPassword" label="現在のパスワード" autocomplete="current-password" error={props.state.passwordError} />
            <PasswordField name="newPassword" label="新しいパスワード（8 文字以上）" autocomplete="new-password" error={props.state.passwordError} />
            <PasswordField name="confirmPassword" label="新しいパスワード（確認）" autocomplete="new-password" error={props.state.passwordError} />
            <div class="row">
              <button type="submit" class="btn">パスワードを変更する</button>
              {props.state.passwordChanged ? <span role="status" class="notice">変更しました。ほかの端末はログアウトされました</span> : null}
            </div>
          </form>
        </section>
      </div>
    </AdminLayout>
  );
}
