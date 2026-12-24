import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { PasswordInput, passwordCss, passwordScript } from "./password-input.tsx";

const css = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:#f5f5f5;color:#111111;font:14px/1.6 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif}
main{width:100%;max-width:400px;display:flex;flex-direction:column;gap:20px;padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px}
.mark{width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#111111;color:#fff;font-weight:700}
h1{margin:0;font-size:22px}
.desc{margin:4px 0 0;font-size:13px;color:#666666}
form{display:flex;flex-direction:column;gap:16px}
label{display:block;margin-bottom:6px;font-size:13px;font-weight:600}
input{width:100%;min-height:40px;padding:0 12px;border:1px solid #d4d4d4;border-radius:8px;font:inherit;background:#fff}
input:focus-visible,button:focus-visible{outline:2px solid #111111;outline-offset:2px}
button{min-height:40px;border:0;border-radius:8px;background:#111111;color:#fff;font:inherit;font-weight:600;cursor:pointer}
button:hover{background:#333}
.error{margin:0;padding:12px;border:1px solid #C2341F;border-radius:8px;background:#FDF1EE;color:#B42A16;font-size:13px}
code{font-size:13px}
`;

function Shell(props: { title: string; description?: string; error?: string; children: Child }) {
  return (
    <html lang="ja">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title}</title>
        <style>{raw(css + passwordCss)}</style>
      </head>
      <body>
        <main>
          <div class="mark" aria-hidden="true">S</div>
          <div>
            <h1>{props.title}</h1>
            {props.description ? <p class="desc">{props.description}</p> : null}
          </div>
          {props.error ? <p class="error" role="alert">{props.error}</p> : null}
          {props.children}
        </main>
        {passwordScript}
      </body>
    </html>
  );
}

function Field(props: { name: string; label: string; type: string; autocomplete: string; value?: string }) {
  return (
    <div>
      <label for={props.name}>{props.label}</label>
      {props.type === "password" ? (
        <PasswordInput id={props.name} autocomplete={props.autocomplete} />
      ) : (
        <input id={props.name} name={props.name} type={props.type} autocomplete={props.autocomplete} value={props.value} required />
      )}
    </div>
  );
}

export function LoginPage(props: { next: string; email?: string; error?: string }) {
  return (
    <Shell title="管理者ログイン" error={props.error}>
      <form method="post" action="/_gateway/login" novalidate>
        <input type="hidden" name="next" value={props.next} />
        <Field name="email" label="メールアドレス" type="email" autocomplete="email" value={props.email} />
        <Field name="password" label="パスワード" type="password" autocomplete="current-password" />
        <button type="submit">ログイン</button>
      </form>
    </Shell>
  );
}

export function SetupGuidePage() {
  return (
    <Shell title="初期セットアップ" description="この画面は、セットアップコマンドが表示する URL からだけ開けます。">
      <p>
        <code>shp setup</code> を実行し、最後に表示される <code>/_gateway/setup?token=…</code> の URL を開いてください。
      </p>
    </Shell>
  );
}

export function SetupPage(props: { token: string; email?: string; name?: string; error?: string }) {
  return (
    <Shell title="初期セットアップ" description="オーナーのアカウントを作成します。この画面は最初の 1 回だけ使えます。" error={props.error}>
      <form method="post" action="/_gateway/setup" novalidate>
        <input type="hidden" name="token" value={props.token} />
        <Field name="email" label="オーナーのメールアドレス" type="email" autocomplete="email" value={props.email} />
        <Field name="password" label="パスワード（8 文字以上）" type="password" autocomplete="new-password" />
        <Field name="name" label="表示名" type="text" autocomplete="name" value={props.name} />
        <button type="submit">セットアップを完了する</button>
      </form>
    </Shell>
  );
}
