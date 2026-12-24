# デプロイ手順書

自分の Cloudflare アカウントに Stagekit を公開する手順です。必要なものは Cloudflare アカウント、Node.js 26 以上、pnpm です。Stagekit は shp ゲートウェイの下で動き、管理者のログインはゲートウェイが担当します。

## 手順（ドメインなし：workers.dev）

1. このリポジトリを GitHub で fork し、clone します。
2. `pnpm install` を実行し、`npx wrangler login` でログインします（初回だけ）。
3. `pnpm shp setup --workers-dev` を実行します。ゲートウェイ用の D1 `shp-gateway`、鍵、secret を作り、ゲートウェイ Worker `shp-gateway` をデプロイします。
4. 最後に表示される `https://shp-gateway.<サブドメイン>.workers.dev/_gateway/setup?token=…` を開き、メールアドレスとパスワードで管理者（オーナー）を作ります。
5. `pnpm --filter @stagekit/web build` のあと `pnpm shp deploy apps/web` を実行します。D1 `shp-stagekit--db`、R2 `shp-stagekit--media` を作り、`https://stagekit.<サブドメイン>.workers.dev` に公開します。
6. 管理画面は `https://stagekit.<サブドメイン>.workers.dev/admin` です。ゲートウェイのダッシュボードからも開けます。

`<サブドメイン>` はアカウントの workers.dev サブドメインです。`setup --workers-dev` は最初にゲートウェイを 1 回デプロイして、その出力の URL から読み取ります。分かっているなら `--subdomain <名前>` で渡すと、この 1 回を省けます。workers.dev のサブドメインをまだ登録していないアカウントでは、wrangler が登録を求めて止まるので、先にダッシュボードの Workers & Pages で登録してください。

## ドメインがある場合

`pnpm shp setup --domain apps.example.com` で、アプリは `<id>.apps.example.com` に出ます（ゾーンに `*.apps` のワイルドカード DNS が要ります。詳細は [packages/cli/README.md](../packages/cli/README.md)）。`--workers-dev` と同時には指定できません。どちらのモードでも、アプリごとの独自ドメインは `pnpm shp domain add stagekit <ホスト名>` で付けられます（ゾーンが同じアカウントにあること）。

## 今の本番からの移行


## Workers Free プランの注意

パスワードのハッシュ化は CPU を使います。実測では、ログイン 1 回で CPU 時間が約 150 ms、初回セットアップで約 100 ms かかりました。Workers Free の CPU 時間の上限は 1 リクエストあたり 10 ms なので、Free プランではログインとセットアップが上限を超えて失敗する恐れがあります（エラー 1102）。管理画面を使うには Workers Paid（月 5 ドル〜）を勧めます。公開ページ `/` の CPU 時間は十数 ms です。

## トラブルシュート

- `R2 is not enabled`：ダッシュボードの Storage & databases → R2 object storage で R2 を有効にし、もう一度実行します。
- `wrangler whoami` が失敗する：`npx wrangler login` をやり直します。
- 複数のアカウントに所属している：`CLOUDFLARE_ACCOUNT_ID` を設定して実行します。
