# stagekit

Cloudflare Workers の上で動く、OSS のリンクまとめサイト（link-in-bio）です。データは D1、画像は R2 に置きます。

画面と機能の紹介は [shp-app.com](https://shp-app.com/) にあります。

## 公開までの手順

stagekit は shp ゲートウェイの下で動くアプリです。ドメインが無くても `workers.dev` で公開できます。

用意するものは、Cloudflare アカウント、Git、Node.js 26 以上、pnpm です。先に Cloudflare のダッシュボードで R2 を有効にし、workers.dev のサブドメインを登録してください。無料プランではログインに失敗することがあるため、Workers Paid（月 5 ドルから）を勧めます。

1. `git clone https://github.com/s11y/shp.git`、`cd shp`、`pnpm install`
2. `npx wrangler login`
3. `pnpm shp setup --workers-dev`（ゲートウェイを作る）
4. 最後に表示される `/_gateway/setup?token=…` の URL を開き、管理者を作る。初期パスワードは無く、メールアドレスとパスワードを自分で決める
5. `pnpm --filter @stagekit/web build` のあと `pnpm shp deploy apps/stagekit`
6. `https://stagekit.<サブドメイン>.workers.dev/admin` を開き、手順 4 のメールアドレスとパスワードでログインする。公開ページは `/admin` を除いた URL

公開ページに自分のドメインを付ける手順は、ドメインの取り方から [docs/domain.md](docs/domain.md) にあります。

自分のドメインでの始め方、更新、パスワードを忘れたときの対処は [docs/deploy.md](docs/deploy.md) にあります。

## 開発

ゲートウェイと stagekit を手元の `wrangler dev` で動かします。

```sh
pnpm install
pnpm --filter @stagekit/web local:setup
pnpm --filter @stagekit/web local
```

1. `local:setup` は開発用の鍵と secret を `apps/stagekit/dev/.dev.vars` に作り、手元の D1 にマイグレーションと初期データを入れます。何度実行しても同じ状態になります。
2. `local` は stagekit をビルドし、ゲートウェイと一緒に起動します。
3. `local:setup` が最後に表示する `http://stagekit.apps.localhost:8787/_gateway/setup?token=…` を開き、管理者を作ります。
4. 公開ページは `http://stagekit.apps.localhost:8787/`、管理画面は `/admin` です。

`pnpm typecheck` と `pnpm test` で検査します。

紹介ページは [site/index.html](site/index.html) です。`pnpm site:deploy` を実行すると、Cloudflare Workers の静的配信で [shp-app.com](https://shp-app.com/) に出ます。

## ほかのアプリ

同じゲートウェイの下で、日程調整アプリ [slotkit](apps/slotkit/README.md) と、URL 短縮アプリ [shortkit](apps/shortkit/README.md) も動きます。

## ライセンス

[MIT](LICENSE)
