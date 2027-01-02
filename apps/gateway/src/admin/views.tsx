import type { AppManifest } from "@shp/app-sdk";
import { Badge, Button, buttonClass, Card, Empty, ErrorNote, Icon, ICONS, Notice, Pager, Row, RowMain, Rows, Select, SelectField, TextField } from "@shp/ui";
import type { Member, MemberInput, OwnSpaceMembers } from "../auth/members.ts";
import type { Operator } from "../auth/session.ts";
import { appAccess, hasOwnSpace, MANAGES, ROLE_LABELS, type MemberRole } from "../domain/member.ts";
import { PasswordField } from "../password-input.tsx";
import { AdminLayout } from "./layout.tsx";

export type InstalledApp = { id: string; name: string; version: string; hosts: { hostname: string; url: string }[]; openAdmin: boolean };

export function DashboardPage(props: { operator: Operator; apps: InstalledApp[] }) {
  return (
    <AdminLayout title="ダッシュボード" section="dashboard" operator={props.operator}>
      <Card id="apps-heading" title={`インストール済みのアプリ（${props.apps.length}）`}>
        {props.apps.length === 0 ? (
          <Empty>
            {props.operator.membership.role === "member" ? (
              "使えるアプリはまだありません。管理者に追加してもらってください。"
            ) : (
              <>アプリはまだありません。<code className="literal">shp install</code> で追加できます。</>
            )}
          </Empty>
        ) : (
          <Rows>
            {props.apps.map((app) => (
              <Row key={app.id} wrap>
                <RowMain title={app.name} sub={app.name !== app.id && app.id}>
                  <span className="links">{app.hosts.map((host) => <a key={host.hostname} href={host.url}>{host.hostname}</a>)}</span>
                </RowMain>
                <Badge>v{app.version}</Badge>
                {app.openAdmin && <a className={buttonClass()} href={`/_gateway/open/${app.id}`}>管理画面を開く</a>}
              </Row>
            ))}
          </Rows>
        )}
      </Card>
    </AdminLayout>
  );
}

export type GrantableApp = Pick<AppManifest, "id" | "name" | "access" | "spaces">;
/** What was typed when a change was refused. `target` is the member being edited; without it, a new one. */
export type MemberDraft = MemberInput & { target?: string };

export type MembersResult =
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  | { kind: "issued"; text: string; name: string; email: string; password: string };

function AppGrants(props: { prefix: string; apps: GrantableApp[]; value: MemberInput["apps"] }) {
  return (
    <fieldset className="grants only-member">
      <legend className="ui-label">使えるアプリ</legend>
      {props.apps.map((app) => {
        const id = `${props.prefix}-app-${app.id}`;
        return (
          <div key={app.id} className="grant">
            <label htmlFor={id}>{app.name}</label>
            <Select id={id} name={`app-${app.id}`} defaultValue={props.value[app.id] ?? ""}>
              <option value="">権限なし</option>
              {app.access === "members" ? <option value="member">{ROLE_LABELS.member}</option> : null}
              <option value="admin">{ROLE_LABELS.admin}</option>
            </Select>
          </div>
        );
      })}
    </fieldset>
  );
}

function MemberFields(props: { prefix: string; choices: readonly MemberRole[]; apps: GrantableApp[]; member?: Member; draft?: MemberInput }) {
  const { member } = props;
  const stored = member && { ...member, apps: Object.fromEntries(Object.entries(member.apps).map(([id, { role }]) => [id, role])) };
  const v: MemberInput = props.draft ?? stored ?? { name: "", email: "", role: "member", apps: {} };
  return (
    <>
      <TextField id={`${props.prefix}-name`} name="name" label="名前" defaultValue={v.name} autoComplete="off" required />
      <TextField id={`${props.prefix}-email`} name="email" label="メールアドレス" type="email" defaultValue={v.email} autoComplete="off" required />
      <SelectField id={`${props.prefix}-role`} name="role" label="役割" defaultValue={v.role}>
        {props.choices.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
      </SelectField>
      <AppGrants prefix={props.prefix} apps={props.apps} value={v.apps} />
      <p className="ui-hint only-managers">オーナーと管理者は、すべてのアプリを管理できます。</p>
    </>
  );
}

function Confirm(props: { action: string; label: string; icon?: string; title: string; body: string; submit: string; danger?: boolean }) {
  return (
    <details>
      <summary className={buttonClass(props.danger ? "danger" : "secondary", Boolean(props.icon))} aria-label={props.label} title={props.icon && props.label}>
        {props.icon ? <Icon d={props.icon} /> : props.label}
      </summary>
      <form className="confirm" method="post" action={props.action}>
        <strong>{props.title}</strong>
        <p>{props.body}</p>
        <div>
          <Button type="submit" variant={props.danger ? "destroy" : "primary"}>{props.submit}</Button>
        </div>
      </form>
    </details>
  );
}

function IssuedPanel(props: { result: Extract<MembersResult, { kind: "issued" }> }) {
  const r = props.result;
  return (
    <Card id="issued-heading" title={`${r.name} さんのパスワード`} strong role="status">
      <p>{r.text}</p>
      <p>このパスワードは今だけ表示されます。この画面を閉じると二度と見られないので、ご本人に直接伝えてください。ログイン後は「アカウント」から変更してもらえます。</p>
      <dl className="secret">
        <dt>メール</dt>
        <dd>{r.email}</dd>
        <dt>パスワード</dt>
        <dd><code className="literal">{r.password}</code></dd>
      </dl>
    </Card>
  );
}

function appSummary(member: Member, apps: GrantableApp[]): string {
  const names = apps.flatMap((app) => {
    const access = appAccess(app, member);
    return access ? [`${app.name}（${access.space === "own" ? "自分のスペース" : ROLE_LABELS[access.role]}）`] : [];
  });
  return names.join("、") || "使えるアプリなし";
}

function DeleteMember(props: { member: Member }) {
  const own = hasOwnSpace(props.member);
  return (
    <Confirm
      action={`/_gateway/members/${encodeURIComponent(props.member.id)}/delete`}
      label="削除"
      icon={ICONS.trash}
      title="メンバーを削除しますか？"
      body={
        own
          ? "ログインできなくなり、この人がアプリで作ったもの（公開中のページや画像など）もすべて消えます。元に戻せません。"
          : "すべてのアプリにログインできなくなり、元に戻せません。このメンバーがアプリで作ったもの（公開中のページなど）は残ります。"
      }
      submit="削除する"
      danger
    />
  );
}

/** What a row's summary looks like it has: a button to open it, then one to close it. The summary is the control. */
function Toggle(props: { icon: string; label: string }) {
  return (
    <>
      <span className={`${buttonClass("secondary", true)} when-closed`} role="img" aria-label={props.label} title={props.label}>
        <Icon d={props.icon} />
      </span>
      <span className={`${buttonClass()} when-open`}>閉じる</span>
    </>
  );
}

export function MembersPage(props: {
  operator: Operator;
  members: Member[];
  own: OwnSpaceMembers;
  apps: GrantableApp[];
  result?: MembersResult;
  draft?: MemberDraft;
}) {
  const { result, draft, apps, own } = props;
  const choices = MANAGES[props.operator.membership.role];
  return (
    <AdminLayout title="メンバー" section="members" operator={props.operator}>
      {result?.kind === "issued" ? <IssuedPanel result={result} /> : null}
      {result?.kind === "notice" ? <Notice role="status">{result.text}</Notice> : null}
      {result?.kind === "error" ? <ErrorNote>{result.text}</ErrorNote> : null}

      <section className="ui-card" aria-labelledby="list-heading">
        <details className="edit" open={draft && !draft.target ? true : undefined}>
          <summary className="member">
            <h2 id="list-heading" className="ui-card-title">メンバー一覧（{props.members.length}）</h2>
            <Toggle icon={ICONS.plus} label="メンバーを追加" />
          </summary>
          <form className="stack adding" method="post" action="/_gateway/members" noValidate>
            <strong>メンバーを追加</strong>
            <MemberFields prefix="add" choices={choices} apps={apps} draft={draft && !draft.target ? draft : undefined} />
            {choices.includes("admin") ? null : <p className="ui-hint">オーナーと管理者の追加・変更・削除は、オーナーだけが行えます。</p>}
            <p className="ui-hint">初期パスワードは自動で作られ、追加後に 1 度だけ表示されます。</p>
            <div>
              <Button type="submit" variant="primary">追加する</Button>
            </div>
          </form>
        </details>
        <Rows>
          {props.members.map((member) => {
            const self = member.id === props.operator.id;
            const base = `/_gateway/members/${encodeURIComponent(member.id)}`;
            const about = (
              <>
                <RowMain title={<span className="name">{member.name}{self ? <Badge tone="dark">自分</Badge> : null}</span>} sub={member.email}>
                  {member.role === "member" ? <span className="ui-row-sub">{appSummary(member, apps)}</span> : null}
                </RowMain>
                <Badge>{ROLE_LABELS[member.role]}</Badge>
              </>
            );
            return (
              <Row key={member.id}>
                {choices.includes(member.role) ? (
                  <details className="edit" open={draft?.target === member.id ? true : undefined}>
                    <summary className="member">
                      {about}
                      <Toggle icon={ICONS.pencil} label="編集" />
                    </summary>
                    {/* A refused draft is drawn as it was typed, and is not stored. */}
                    <form className="stack" method="post" action={`${base}/update`} noValidate data-save={draft?.target === member.id ? undefined : ""}>
                      <MemberFields prefix={`edit-${member.id}`} choices={choices} apps={apps} member={member} draft={draft?.target === member.id ? draft : undefined} />
                      <div>
                        <Button type="submit" variant="primary">保存する</Button>
                      </div>
                    </form>
                    {self ? null : (
                      <div className="acts">
                        <DeleteMember member={member} />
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
                  <div className="member">{about}</div>
                )}
              </Row>
            );
          })}
        </Rows>
      </section>

      {own.total > 0 ? (
        <Card id="own-heading" title={`自分のスペースを使う人（${own.total}）`}>
          <p className="ui-hint">アプリの中で、自分が作ったものだけを扱えます。名前やログインの情報は、ここでは変えられません。</p>
          <Rows>
            {own.members.map((member) => (
              <Row key={member.id} wrap>
                <RowMain title={member.name} sub={member.email}>
                  <span className="ui-row-sub">{appSummary(member, apps)}</span>
                </RowMain>
                <DeleteMember member={member} />
              </Row>
            ))}
          </Rows>
          <Pager page={own.page} pages={own.pages} link={(page, look) => <a href={`/_gateway/members?own=${page}`} {...look} />} />
        </Card>
      ) : null}
    </AdminLayout>
  );
}

export type AccountState = {
  profile?: { name: string; email: string; error?: string; saved?: boolean };
  passwordError?: { field: "currentPassword" | "newPassword" | "confirmPassword"; message: string };
  passwordChanged?: boolean;
  deleteError?: string;
};

export function AccountPage(props: { operator: Operator; state: AccountState }) {
  const { passwordError, passwordChanged } = props.state;
  const profile = props.state.profile ?? { name: props.operator.name, email: props.operator.email };
  const own = hasOwnSpace(props.operator.membership);
  const errorOf = (field: string) => (passwordError?.field === field ? passwordError.message : undefined);
  return (
    <AdminLayout title="アカウント" section="account" operator={props.operator}>
      <Card id="profile-heading" title={own ? "名前" : "名前とメールアドレス"}>
        <ErrorNote>{profile.error}</ErrorNote>
        <form className="stack" method="post" action="/_gateway/account/profile" noValidate data-save={profile.error ? undefined : ""}>
          <TextField name="name" label="名前" defaultValue={profile.name} autoComplete="name" required />
          {own ? null : <TextField name="email" label="メールアドレス" type="email" defaultValue={profile.email} autoComplete="email" required />}
          <div className="actions">
            <Button type="submit" variant="primary">保存する</Button>
            {profile.saved ? <Notice role="status">保存しました</Notice> : null}
          </div>
        </form>
      </Card>
      {own ? (
        <Card id="delete-heading" title="アカウントの削除">
          <ErrorNote>{props.state.deleteError}</ErrorNote>
          <p className="ui-hint">作ったページ、画像、アクセスの記録、登録した情報をすべて消します。</p>
          <Confirm
            action="/_gateway/account/delete"
            label="アカウントを削除"
            title="アカウントを削除しますか？"
            body="公開ページもすぐに見られなくなります。元に戻せません。"
            submit="すべて削除する"
            danger
          />
        </Card>
      ) : (
        <Card id="password-heading" title="パスワードの変更">
          <form className="stack" method="post" action="/_gateway/account/password" noValidate>
            <PasswordField id="currentPassword" label="現在のパスワード" autoComplete="current-password" error={errorOf("currentPassword")} />
            <PasswordField id="newPassword" label="新しいパスワード（8 文字以上）" autoComplete="new-password" error={errorOf("newPassword")} />
            <PasswordField id="confirmPassword" label="新しいパスワード（確認）" autoComplete="new-password" error={errorOf("confirmPassword")} />
            <div className="actions">
              <Button type="submit" variant="primary">パスワードを変更する</Button>
              {passwordChanged ? <Notice role="status">変更しました。ほかの端末はログアウトされました</Notice> : null}
            </div>
          </form>
        </Card>
      )}
    </AdminLayout>
  );
}
