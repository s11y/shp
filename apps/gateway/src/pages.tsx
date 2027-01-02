import { Button, buttonClass, ErrorNote, Mark, TextField } from "@shp/ui";
import type { ReactNode } from "react";
import { Document } from "./document.tsx";
import { PasswordField } from "./password-input.tsx";

function Shell(props: { title: string; description?: string; error?: string; children: ReactNode }) {
  return (
    <Document>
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

const GOOGLE_ERRORS: Record<string, string> = {
  access_denied: "Google でのログインを中止しました",
  signup_disabled: "この Google アカウントは登録されていません。新しい登録は受け付けていません",
  account_not_linked: "このメールアドレスは、パスワードで登録されています。メールアドレスとパスワードでログインしてください",
  email_not_verified: "この Google アカウントは、メールアドレスの確認が済んでいません。Google で確認を済ませてから、もう一度お試しください",
};

/** What to say about an error code that sign-in with Google came back with. */
export const googleError = (code: string): string =>
  (Object.hasOwn(GOOGLE_ERRORS, code) && GOOGLE_ERRORS[code]) || "Google でログインできませんでした。もう一度お試しください";

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** `signUp`: pressing it also lets someone new in. */
export type GoogleButton = { href: string; signUp: boolean };

export function LoginPage(props: { next: string; email?: string; error?: string; google: GoogleButton | null }) {
  const { google } = props;
  return (
    <Shell title={google ? "ログイン" : "管理者ログイン"} error={props.error}>
      {google ? (
        <>
          <div className="notes">
            <a className={buttonClass()} href={google.href}><GoogleMark />Google で続ける</a>
            {google.signUp ? <p className="ui-hint">初めての方は、続けて登録できます。</p> : null}
          </div>
          <p className="or">または</p>
        </>
      ) : null}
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

export function SignupPage(props: { appName: string; termsUrl: string; privacyUrl: string; termsVersion: string; person: { name: string; email: string }; error?: string }) {
  return (
    <Shell title={`${props.appName} に登録する`} error={props.error}>
      <dl className="secret">
        <dt>名前</dt>
        <dd>{props.person.name}</dd>
        <dt>メール</dt>
        <dd>{props.person.email}</dd>
      </dl>
      <p>
        <a href={props.termsUrl} target="_blank" rel="noreferrer">利用規約</a>と
        <a href={props.privacyUrl} target="_blank" rel="noreferrer">プライバシーポリシー</a>を確認してください。
      </p>
      <div className="stack">
        <form className="stack" method="post" action="/_gateway/signup">
          <input type="hidden" name="termsVersion" value={props.termsVersion} />
          <Button type="submit" variant="primary">同意して始める</Button>
        </form>
        <CancelSignup label="やめる" />
      </div>
    </Shell>
  );
}

export function SignupClosedPage() {
  return (
    <Shell title="登録を受け付けていません" description="新しい登録は、いま受け付けていません。入力された情報は残しません。">
      <CancelSignup label="ログイン画面に戻る" />
    </Shell>
  );
}

function CancelSignup(props: { label: string }) {
  return (
    <form className="stack" method="post" action="/_gateway/signup/cancel">
      <Button type="submit">{props.label}</Button>
    </form>
  );
}

export function AccountDeletedPage() {
  return <Shell title="アカウントを削除しました" description="作ったページと画像、登録した情報を消しました。ご利用ありがとうございました。">{null}</Shell>;
}
