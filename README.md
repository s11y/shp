# Stagekit

Cloudflare Workers の上で動く、OSS のリンクまとめサイト（link-in-bio）です。データは D1、画像は R2 に置きます。

画面と機能の紹介は [s11y.github.io/shp](https://s11y.github.io/shp/) にあります。

## 公開までの手順

Stagekit は shp ゲートウェイの下で動くアプリです。ドメインが無くても `workers.dev` で公開できます。

1. このリポジトリを fork して clone する
2. `pnpm install`、`npx wrangler login`
3. `pnpm shp setup --workers-dev`（ゲートウェイを作る。最後に表示される `/_gateway/setup?token=…` を開いて管理者を作る）
4. `pnpm --filter @stagekit/web build` のあと `pnpm shp deploy apps/web`
5. `https://stagekit.<サブドメイン>.workers.dev` が公開ページ、`/admin` が管理画面

詳しい手順は [docs/deploy.md](docs/deploy.md) を見てください。

## 開発

ゲートウェイと Stagekit を手元の `wrangler dev` で動かします。

```sh
pnpm install
pnpm --filter @stagekit/web local:setup
pnpm --filter @stagekit/web local
```

1. `local:setup` は開発用の鍵と secret を `apps/web/dev/.dev.vars` に作り、手元の D1 にマイグレーションと初期データを入れます。何度実行しても同じ状態になります。
2. `local` は Stagekit をビルドし、ゲートウェイと一緒に起動します。
3. `local:setup` が最後に表示する `http://stagekit.apps.localhost:8787/_gateway/setup?token=…` を開き、管理者を作ります。
4. 公開ページは `http://stagekit.apps.localhost:8787/`、管理画面は `/admin` です。

`pnpm typecheck` と `pnpm test` で検査します。

紹介ページは [site/index.html](site/index.html) です。コミットしたあと `pnpm site:deploy` を実行すると、`gh-pages` ブランチ経由で GitHub Pages に出ます。

## ライセンス

[MIT](LICENSE)
