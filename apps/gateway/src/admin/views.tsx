import type { Member } from "../auth/members.ts";
import type { Operator } from "../auth/session.ts";
import { MEMBER_ROLES, ROLE_LABELS, type MemberRole } from "../domain/member.ts";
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
            <p class="muted">アプリはまだありません。<code>shp install</code> で追加できます。</p>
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

export type MembersResult =
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  | { kind: "issued"; text: string; name: string; email: string; password: string };

function RoleSelect(props: { id: string; value: MemberRole }) {
  return (
    <div>
      <label for={props.id}>役割</label>
      <select id={props.id} name="role">
        {MEMBER_ROLES.map((role) => (
          <option value={role} selected={role === props.value}>{ROLE_LABELS[role]}</option>
        ))}
      </select>
    </div>
  );
}

function MemberFields(props: { prefix: string; member?: Member; draft?: { name: string; email: string; role: MemberRole } }) {
  const v = props.draft ?? props.member ?? { name: "", email: "", role: "member" as MemberRole };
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
      <RoleSelect id={`${props.prefix}-role`} value={v.role} />
    </>
  );
}

function Confirm(props: { action: string; label: string; title: string; body: string; submit: string; danger?: boolean }) {
  return (
    <details>
      <summary class={props.danger ? "danger" : undefined}>{props.label}</summary>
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

export function MembersPage(props: {
  operator: Operator;
  members: Member[];
  canManage: boolean;
  result?: MembersResult;
  draft?: { name: string; email: string; role: MemberRole; target?: string };
}) {
  const { result, draft } = props;
  return (
    <AdminLayout title="メンバー" section="members" operator={props.operator}>
      <div class="page">
        <h1>メンバー</h1>
        {result?.kind === "issued" ? <IssuedPanel result={result} /> : null}
        {result?.kind === "notice" ? <p class="notice" role="status">{result.text}</p> : null}
        {result?.kind === "error" ? <p class="error" role="alert">{result.text}</p> : null}

        {props.canManage ? (
          <section class="card" aria-labelledby="add-heading">
            <h2 id="add-heading">メンバーを追加</h2>
            <form class="stack" method="post" action="/_gateway/members" novalidate>
              <MemberFields prefix="add" draft={draft && !draft.target ? draft : undefined} />
              <p class="small muted">初期パスワードは自動で作られ、追加後に 1 度だけ表示されます。</p>
              <div class="row">
                <button type="submit" class="btn">追加する</button>
              </div>
            </form>
          </section>
        ) : (
          <p class="muted">メンバーの追加・変更・削除はオーナーだけが行えます。</p>
        )}

        <section class="card" aria-labelledby="list-heading">
          <h2 id="list-heading">メンバー一覧（{props.members.length}）</h2>
          <ul class="list">
            {props.members.map((member) => {
              const self = member.id === props.operator.id;
              const base = `/_gateway/members/${encodeURIComponent(member.id)}`;
              return (
                <li class="item">
                  <div class="grow">
                    <span class="title">
                      {member.name}
                      {self ? <span class="badge dark">自分</span> : null}
                    </span>
                    <span class="small muted break">{member.email}</span>
                  </div>
                  <span class="badge">{ROLE_LABELS[member.role]}</span>
                  {props.canManage ? (
                    <div class="acts">
                      <details open={draft?.target === member.id ? true : undefined}>
                        <summary aria-label={`${member.name}を編集`}>編集</summary>
                        <form class="panel" method="post" action={`${base}/update`} novalidate>
                          <MemberFields prefix={`edit-${member.id}`} member={member} draft={draft?.target === member.id ? draft : undefined} />
                          <div class="row">
                            <button type="submit" class="btn">保存する</button>
                          </div>
                        </form>
                      </details>
                      {self ? null : (
                        <>
                          <Confirm
                            action={`${base}/reset`}
                            label="パスワード再発行"
                            title="パスワードを再発行しますか？"
                            body="今のパスワードと、このメンバーのログイン中の端末はすべて無効になります。"
                            submit="再発行する"
                          />
                          <Confirm
                            action={`${base}/delete`}
                            label="削除"
                            title="メンバーを削除しますか？"
                            body="ログインできなくなり、元に戻せません。"
                            submit="削除する"
                            danger
                          />
                        </>
                      )}
                    </div>
                  ) : null}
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
