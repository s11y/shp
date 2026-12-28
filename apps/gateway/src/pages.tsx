import { Button, ErrorNote, Mark, TextField } from "@shp/ui";
import type { ReactNode } from "react";
import { Document } from "./document.tsx";
import { PasswordField } from "./password-input.tsx";

function Shell(props: { title: string; description?: string; error?: string; children: ReactNode }) {
  return (
    <Document title={props.title}>
      <div className="gate">
        <main>
          <Mark />
          <div className="notes">
            <h1 className="ui-title">{props.title}</h1>
            {props.description ? <p className="ui-empty">{props.description}</p> : null}
          </div>
          <ErrorNote>{props.error}</ErrorNote>
          {props.children}
        </main>
      </div>
    </Document>
  );
}

export function LoginPage(props: { next: string; email?: string; error?: string }) {
  return (
    <Shell title="管理者ログイン" error={props.error}>
      <form className="stack" method="post" action="/_gateway/login" noValidate>
        <input type="hidden" name="next" value={props.next} />
        <TextField name="email" label="メールアドレス" type="email" autoComplete="email" defaultValue={props.email} required />
        <PasswordField id="password" label="パスワード" autoComplete="current-password" />
        <Button type="submit" variant="primary">ログイン</Button>
      </form>
    </Shell>
  );
}

export function SetupGuidePage() {
  return (
    <Shell title="初期セットアップ" description="この画面は、セットアップコマンドが表示する URL からだけ開けます。">
      <p>
        <code className="literal">shp setup</code> を実行し、最後に表示される <code className="literal">/_gateway/setup?token=…</code> の URL を開いてください。
      </p>
    </Shell>
  );
}

export function SetupPage(props: { token: string; email?: string; name?: string; error?: string }) {
  return (
    <Shell title="初期セットアップ" description="オーナーのアカウントを作成します。この画面は最初の 1 回だけ使えます。" error={props.error}>
      <form className="stack" method="post" action="/_gateway/setup" noValidate>
        <input type="hidden" name="token" value={props.token} />
        <TextField name="email" label="オーナーのメールアドレス" type="email" autoComplete="email" defaultValue={props.email} required />
        <PasswordField id="password" label="パスワード（8 文字以上）" autoComplete="new-password" />
        <TextField name="name" label="表示名" autoComplete="name" defaultValue={props.name} required />
        <Button type="submit" variant="primary">セットアップを完了する</Button>
      </form>
    </Shell>
  );
}
