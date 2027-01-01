# mailkit

メールの購読者を集めて、お知らせを一斉に送るアプリです。shp ゲートウェイの下で、Cloudflare Workers と D1 で動きます。メールの送信には、自分の [Resend](https://resend.com/) アカウントを使います。登録する人はログインしません。

- **登録ページ**：メールアドレスを入力した人に確認メールを送り、本人が確認したら購読者に加えます。
- **購読者**：一覧で状態を確かめ、メールアドレスで探せます。CSV からの追加と、CSV でのダウンロードもできます。
- **メール**：見出し、箇条書き、太字、リンクを使って書き、プレビューで確かめます。自分へのテスト送信もできます。
- **解除**：どのメールにも解除のリンクが付きます。解除した人、メールが届かなかった人、迷惑メールとして報告した人には、次から送りません。

## 公開する

先に[ゲートウェイを作ります](../../docs/deploy.md)。

1. Resend でアカウントを作り、[ドメインを追加](https://resend.com/domains)します。表示された DNS レコードを登録し、状態が **Verified** になるまで待ちます。
2. Resend の [API Keys](https://resend.com/api-keys) で、権限が **Full access** のキーを作ります。送信専用のキーでは動きません。
3. リポジトリの一番上で、mailkit を公開します。

   ```sh
   pnpm --filter @mailkit/web build
   pnpm shp deploy apps/mailkit
   ```

4. API キーを登録します。`Enter a secret value:` と聞かれたら、キーを貼り付けます。

   ```sh
   pnpm exec wrangler secret put RESEND_API_KEY --name shp-mailkit
   ```

5. `https://mailkit.<サブドメイン>.workers.dev/admin` を開き、「設定」で差出人と住所を保存します。保存すると、Resend に `mailkit` という Segment と、解除や不達を受け取る Webhook ができます。

`https://mailkit.<サブドメイン>.workers.dev` が登録ページです。独自ドメインを付ける手順は「[独自ドメインを付ける](../../docs/domain.md)」にあります。付けたあとは「設定」を開き、どこかを変えて保存し直してください。Webhook の送り先が新しいドメインに変わります。

## 手元で動かす

```sh
pnpm install
pnpm --filter @mailkit/web local:setup
pnpm --filter @mailkit/web local
```

別のターミナルで、Resend の代わりになるサーバーも動かします。

```sh
pnpm --filter @mailkit/web local:resend
```

`local:setup` が最後に表示する URL を開いて管理者を作ると、`http://mailkit.apps.localhost:8787/admin` を使えます。「設定」の差出人には、`news@example.com` のように `example.com` のアドレスを入れます。メールはどこにも届きません。宛先とリンクが、`local:resend` のターミナルに表示されます。

## 知っておくこと

- mailkit を使えるのは、オーナーと、ゲートウェイで mailkit の「管理者」にした人です。全員が購読者の一覧を見て、メールを送れます。
- 購読者のメールアドレスは、自分の D1 と Resend の両方に保存されます。購読者を削除すると、1 分ほどで両方から消えます。
- 送信ボタンを押してから、実際に送り始めるまで 1 分ほどかかります。それまでは取り消せます。CSV で大勢を追加した直後は、Resend への登録が終わるまで待ってから送ります。
- 送れる数と料金は、Resend の[プラン](https://resend.com/pricing)で決まります。確認メールとテストメールは、一斉配信とは別の上限で数えられます。
- 解除は、Resend のアカウント全体に効きます。同じアカウントからほかの一斉配信もしていると、そちらも止まります。
- CSV で追加できるのは、受け取りに同意した人だけです。一度に 5,000 人まで追加できます。
- 確認メールのリンクは 7 日間使えます。確認されなかったアドレスは、そのあと消えます。
- 開封とクリックは計測しません。
