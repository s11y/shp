# アプリ内ブラウザから Safari・Chrome へ

管理画面の「ページ」で、リンクと SNS アカウントごとに「外部ブラウザで開く」を選ぶ（`openInBrowser`。無ければオフ）。オンのリンクは、SNS アプリの中で公開ページを開いた訪問者がタップすると、外部ブラウザに向かう。オフのリンクと、通常のブラウザで開いたときのリンクは変わらない。ページ自体はどのアプリでもそのまま表示する。

## アプリごとの動き（オンのリンク）

判定は User-Agent で行う。表の正本は `apps/web/src/domain/in-app.ts`。

| アプリ | iOS | Android |
|---|---|---|
| LINE | リンク先の URL に `openExternalBrowser=1` を足す | 同じ |
| Instagram | `instagram://extbrowser/?url=` | `intent://` |
| Threads・Facebook・X・TikTok | そのまま開く | `intent://` |

- 起点は常にタップ。Android の `intent://` は、Chrome の仕様ではユーザー操作がないと起動しない。
- iOS の Threads・Facebook・X は、リンクを書き換えない。`barcelona://` や `x-safari-https://` はリンクごとに使える根拠が弱く、外れるとリンクが反応しなくなるため。
- iOS の TikTok には、知られている抜け道がない。
- LINE の公式ドキュメントは、パラメータが LINE から開くすべての URL に効くとしている（LIFF を除く）。LINE 内のウェブページでのタップには触れていないので、実機で確認する。

## 判定できないもの

- Telegram：User-Agent に印がない。
- iPad で User-Agent が Mac になるアプリ内ブラウザ。

## 根拠

LINE の公式ドキュメントを除き、非公式な情報に基づく。スキームはアプリの更新で使えなくなりうるので、実機で確認する。

| 内容 | 出典 |
|---|---|
| LINE の `openExternalBrowser=1`（公式） | https://developers.line.biz/en/docs/line-login/using-line-url-scheme/ |
| `instagram://extbrowser` はタップから使う | https://jhrun.com/2026/07/inappbrowserescaper-v1-0-1-improved-instagram-ios-escape/ |
| Instagram・Threads・Facebook・X の実機確認（事業者のブログ） | https://plugwith.me/blog/what-escapes-instagram-in-app-browser-in-2026/ |
| Threads・Facebook はメニューから開くしかないという反対の報告 | https://dev.to/denis_zaiarnyi_f0b120d959/getting-users-out-of-instagram-telegram-and-viber-in-app-browsers-what-actually-works-in-2026-3140 |
| Android の `intent://` の仕様 | https://developer.chrome.com/docs/android/intents |
| テストの User-Agent | https://github.com/shalanah/inapp-spy/blob/main/src/tests/mobile.ts |
