# shp

自分の Cloudflare アカウントで動かす、小さな Web アプリ集です。使いたいアプリだけを選んで公開できます。ページもデータも自分のアカウントに置かれます。

## アプリ

| アプリ | できること | 保存先 |
|---|---|---|
| [stagekit](apps/stagekit/README.md) | SNS やショップへのリンクを 1 ページにまとめる | D1、R2 |
| [slotkit](apps/slotkit/README.md) | リンクを送って、相手と予定を決める | D1 |
| [shortkit](apps/shortkit/README.md) | 短縮URLとQRコードを作り、クリック数を見る | D1 |
| [mailkit](apps/mailkit/README.md) | メールの購読者を集めて、お知らせを一斉に送る（Resend のアカウントが必要） | D1、Resend |

どのアプリも、共通のゲートウェイの下で動きます。ログイン、メンバーと権限の管理、アプリごとの URL の割り当ては、ゲートウェイが受け持ちます。公開ページ、予約ページ、短縮URL、メールの登録ページを開く人はログインしません。

画面は紹介ページで見られます。[stagekit](https://shp-app.com/stagekit/)、[slotkit](https://shp-app.com/slotkit/)、[shortkit](https://shp-app.com/shortkit/)

## 公開する

次のものを用意します。

- Cloudflare アカウント。先にダッシュボードで workers.dev のサブドメインを登録します。stagekit を使うなら、R2 も有効にします。
- Git、Node.js 26 以上、pnpm

無料プランではログインに失敗することがあるため、Workers Paid（月 5 ドルから）を勧めます。ドメインは無くてもかまいません。

1. コードを手元に置き、Cloudflare にログインします。

   ```sh
   git clone https://github.com/s11y/shp.git
   cd shp
   pnpm install
   npx wrangler login
   ```

2. ゲートウェイを作ります。

   ```sh
   pnpm shp setup --workers-dev
   ```

3. 最後に表示される `/_gateway/setup?token=…` の URL を開き、管理者のメールアドレスとパスワードを決めます。
4. 使いたいアプリをビルドして公開します。次は stagekit の例です。ほかのアプリでは、2 か所の `stagekit` を `slotkit`、`shortkit`、`mailkit` のどれかに替えます。

   ```sh
   pnpm --filter @stagekit/web build
   pnpm shp deploy apps/stagekit
   ```

5. `https://<アプリ名>.<サブドメイン>.workers.dev/admin` を開き、手順 3 のメールアドレスとパスワードでログインします。

アプリを増やすときは、手順 4 と 5 を繰り返します。

- [デプロイ手順書](docs/deploy.md)：自分のドメインでの始め方、メンバーの追加、更新、困ったときの対処
- [独自ドメインを付ける](docs/domain.md)：ドメインの取り方と付け方

## 開発

ゲートウェイとアプリを手元の `wrangler dev` で動かします。Cloudflare には何も作りません。次は stagekit の例です。ほかのアプリでは `@slotkit/web`、`@shortkit/web`、`@mailkit/web` のどれかに替えます。

```sh
pnpm install
pnpm --filter @stagekit/web local:setup
pnpm --filter @stagekit/web local
```

起動したら、`local:setup` が最後に表示した URL を開いて管理者を作ります。管理画面は `http://<アプリ名>.apps.localhost:8787/admin` です。

`local:setup` は、開発用の鍵と手元のデータベースを用意します。何度実行してもかまいません。データはアプリごとに分かれているので、管理者もアプリごとに作ります。

`pnpm typecheck` と `pnpm test` で、すべてのアプリとパッケージを検査します。

| 場所 | 中身 |
|---|---|
| `apps/gateway` | ログイン、権限、URL の割り当てを受け持つゲートウェイ |
| `apps/stagekit`、`apps/slotkit`、`apps/shortkit`、`apps/mailkit` | アプリ |
| [`packages/cli`](packages/cli/README.md) | `pnpm shp` コマンド（説明は英語） |
| [`packages/ui`](packages/ui/README.md) | 管理画面で共通の見た目と部品 |
| `packages/app-sdk` | アプリの定義と、ゲートウェイから渡されるログイン情報の確認 |
| `site` | [shp-app.com](https://shp-app.com/) の紹介ページ。`pnpm site:deploy` で公開します |

## ライセンス

[MIT](LICENSE)
