# デプロイ手順書

自分の Cloudflare アカウントに stagekit を公開する手順です。stagekit は shp ゲートウェイの下で動き、管理者のログインはゲートウェイが担当します。

## 事前準備

手元のパソコンに Git、Node.js 26 以上、pnpm を入れます。

Cloudflare では、ダッシュボードで次の 3 つを済ませます。

1. **R2 を有効にします。** Storage & databases → R2 → Overview を開き、R2 の申し込みを完了します。画像の保存に使います。
2. **workers.dev のサブドメインを登録します。** Workers & Pages で設定します。公開ページの URL に入るので、人に見せてよい名前にしてください。以下では `<サブドメイン>` と書きます。
3. **Workers Paid（月 5 ドルから）に申し込みます。** 必須ではありませんが、勧めます。Workers Free では CPU 時間の上限を超え、管理者の作成やログインに失敗することがあります。

ドメインは無くても公開できます。アプリを自分のドメインの下に置きたい場合は、先に「[自分のドメインで始める場合](#自分のドメインで始める場合)」を読んでください。

## 公開する

1. コードを手元に置きます。

   ```sh
   git clone https://github.com/s11y/shp.git
   cd shp
   pnpm install
   ```

2. Cloudflare にログインします。

   ```sh
   npx wrangler login
   ```

3. ゲートウェイを作ります。データベース、鍵、Worker `shp-gateway` と `gateway` が自分のアカウントにできます。

   ```sh
   pnpm shp setup --workers-dev
   ```

4. 最後に表示される `https://gateway.<サブドメイン>.workers.dev/_gateway/setup?token=…` を開き、管理者（オーナー）を作ります。初期パスワードはありません。次の 3 つを自分で決めて入力します。
   - メールアドレス。ログインに使います。
   - パスワード。8 文字以上 128 文字以内です。
   - 表示名。

5. stagekit を公開します。

   ```sh
   pnpm --filter @stagekit/web build
   pnpm shp deploy apps/stagekit
   ```

## ログインする

手順 4 で決めたメールアドレスとパスワードは、次の 2 つの画面で共通です。

| 画面 | URL | できること |
|---|---|---|
| stagekit の管理画面 | `https://stagekit.<サブドメイン>.workers.dev/admin` | ページの編集 |
| ゲートウェイのダッシュボード | `https://gateway.<サブドメイン>.workers.dev` | メンバーの追加、パスワードの変更 |

ログイン状態は画面ごとに別です。ダッシュボードにログインしたあとで `/admin` を直接開くと、もう一度ログインを求められます。ダッシュボードの「管理画面を開く」や、アプリの「アカウント」から移ると、ログインし直さずに済みます。ログアウトすると、ほかの端末も含めて、その人のログインがすべて終わります。

公開ページは `https://stagekit.<サブドメイン>.workers.dev` です。誰でもログインなしで見られます。独自ドメインを付けると、`workers.dev` の URL は使われなくなります。

## ほかの人にも使ってもらう

ダッシュボードの「メンバー」を開き、右上の「＋」で追加します。初期パスワードは追加した直後に 1 度だけ表示されるので、本人に伝えてください。メールは送りません。

| 役割 | 使えるアプリ | 追加・変更・削除できる相手 |
|---|---|---|
| オーナー | すべて（管理者として） | 全員 |
| 管理者 | すべて（管理者として） | メンバー |
| メンバー | 選んだアプリだけ | なし |

メンバーには、アプリごとに「権限なし」「メンバー」「管理者」を選びます。stagekit は、どちらを選んでも公開ページを編集できます。slotkit の「管理者」は、全員の予約ページと予定を見て止められます。shortkit の「管理者」は、全員のリンクを見て、リンク元を変えたり削除したりできます。sendkit には「管理者」だけがあり、購読者の一覧を見て、メールを送れます。

あとからアプリを追加しても、メンバーは自動では使えるようになりません。使う人の「編集」で選んでください。

メンバーを削除すると、すぐにログインできなくなります。その人がアプリで作ったものは残ります。slotkit を使っていた人なら、slotkit の「全員の予定」で予約ページの受付を止めてください。

## Google で会員登録を受け付ける

メンバーを 1 人ずつ追加する代わりに、Google アカウントを持つ人が自分で登録できるようにします。初めは無効です。登録した人は、stagekit で自分のページだけを作って編集できます。ほかの人のページや、ほかのアプリは開けません。

利用規約とプライバシーポリシーのページを、先に公開しておいてください。登録する人は、この 2 つを見て同意してから始めます。

1. [Google Cloud Console](https://console.cloud.google.com/auth/clients) で OAuth クライアントを作ります。種類は「ウェブ アプリケーション」です。「承認済みのリダイレクト URI」に次の URL を入れます。

   ```text
   https://<ダッシュボードのホスト名>/_gateway/api/auth/callback/google
   ```

2. 表示されたクライアント ID とクライアント シークレットを、ゲートウェイに登録します。コマンドを実行すると値を聞かれるので、貼り付けます。

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID --name shp-gateway
   npx wrangler secret put GOOGLE_CLIENT_SECRET --name shp-gateway
   ```

   ダッシュボードと stagekit のログイン画面に「Google で続ける」が出ます。まだ誰も登録できません。

3. 登録の受け付けを始めます。

   ```sh
   pnpm shp signup enable stagekit \
     --terms-url https://example.com/terms \
     --privacy-url https://example.com/privacy \
     --terms-version 2027-01-01
   ```

   `--terms-version` は、誰がどの版に同意したかを残すための名前です。規約を変えたら、新しい版の名前でもう一度実行します。登録済みの人に同意を求め直すことはありません。

受け付けを止めるには `pnpm shp signup disable` を実行します。登録済みの人は、そのままログインできます。

- パスワードで登録されているメールアドレスでは、Google からログインできません。今までどおりパスワードを使います。
- 登録した人は「メンバー」画面の「自分のスペースを使う人」に出ます。
- 問題のあるページは、stagekit の「ページ一覧」で停止できます。公開ページが 404 になり、本人も編集できなくなります。内容は残るので、あとで再開できます。見ている場所によっては、最大 60 秒ほど前のページが残ります。停止しても、画像の URL を直接知っている人はその画像を開けます。「ページ一覧」は、登録した人のページができると、オーナーと管理者のメニューに出ます。持ち主のメールアドレスも出るので、止める前に連絡できます。
- 登録した人は、「アカウント」から自分でアカウントを削除できます。ページ、画像、アクセスの記録も消えます。オーナーや管理者が「メンバー」画面から削除したときも同じです。元には戻せません。

## 新しい版にする

```sh
git pull
pnpm install
pnpm shp setup --workers-dev
pnpm --filter @stagekit/web build
pnpm shp deploy apps/stagekit
```

`setup` はゲートウェイのデータベースを新しい版に合わせます。管理者のアカウントとページの内容は残ります。自分のドメインで始めた場合は、最初と同じ `--domain` と `--zone` を付けて `setup` を実行します。

## 自分のドメインで始める場合

始めたあとで `--workers-dev` と `--domain` を切り替えることはできません。公開ページやダッシュボードに 1 つずつ独自ドメインを付けたい場合は、`--workers-dev` で始めて、「[独自ドメインを付ける](domain.md)」に進んでください。

`--domain` に渡すドメインの下に、`gateway.<ドメイン>` と `stagekit.<ドメイン>` ができます。どのドメインを渡すかで、必要な準備が変わります。

| 渡すドメイン | stagekit の URL | 注意 |
|---|---|---|
| `example.com` | `https://stagekit.example.com` | Cloudflare の無料の証明書で動きます。`*.example.com` へのアクセスはゲートウェイに届くため、プロキシを有効にしている既存のサブドメインが見られなくなることがあります。 |
| `apps.example.com` | `https://stagekit.apps.example.com` | 無料の証明書は 2 段目のサブドメインに[対応していません](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/)。有料の Advanced Certificate Manager で `*.apps.example.com` の証明書を用意しないと、HTTPS でつながりません。 |

1. ドメインを、公開先と同じ Cloudflare アカウントで使えるようにします。「[ドメインを新しく取る](domain.md#ドメインを新しく取る)」か「[持っているドメインを Cloudflare につなぐ](domain.md#持っているドメインを-cloudflare-につなぐ)」の手順で、**Active** になるまで進めます。
2. そのドメインの DNS に、ワイルドカードのレコードを追加します。種類は `AAAA`、内容は `100::`、プロキシは有効にします。名前は、`example.com` を渡すなら `*`、`apps.example.com` を渡すなら `*.apps` です。
3. 「[公開する](#公開する)」の手順 3 で、`--workers-dev` の代わりに `--domain` を付けます。`example.co.jp` のようなドメインでは `--zone example.co.jp` も付けます。

   ```sh
   pnpm shp setup --domain example.com
   ```

## 公開ページに独自ドメインを付ける

公開したあとで、いつでも付けられます。ドメインの取り方、ほかの会社で取ったドメインのつなぎ方、付け方は「[独自ドメインを付ける](domain.md)」にあります。

## 困ったとき

- **セットアップ URL を失くした。** 管理者を作る前なら、`pnpm shp setup --workers-dev --new-token` で新しい URL を表示できます。自分のドメインで始めた場合は、`--workers-dev` を最初と同じ `--domain` に替えます。
- **パスワードを忘れた。** `pnpm shp reset-password <メールアドレス>` を実行すると、新しいパスワードが 1 回だけ表示されます。ログインしたあと、ダッシュボードの「アカウント」で変更してください。
- **ログインに使うメールアドレスを忘れた。** 次のコマンドで、登録されているメンバーのメールアドレス、名前、役割を表示できます。`owner` がオーナーです。データは変わりません。

  ```sh
  npx wrangler d1 execute shp-gateway --remote --command "SELECT users.email, users.name, members.role FROM users JOIN members ON members.user_id = users.id"
  ```

- **管理者の作成やログインで `1102` のエラーが出る。** CPU 時間の上限を超えています。Workers Paid に切り替えてください。
- **`already has a Worker named "gateway"` と出る。** ゲートウェイの URL に使う名前の Worker が、すでにアカウントにあります。その Worker の名前を変えるか削除してから、もう一度実行します。
- **`R2 is not enabled` と出る。** 事前準備の 1 を済ませ、もう一度実行します。
- **workers.dev のサブドメインの登録を求められて止まる。** 事前準備の 2 を済ませ、もう一度実行します。
- **`wrangler whoami` が失敗する。** `npx wrangler login` をやり直します。
- **複数の Cloudflare アカウントに所属している。** 環境変数 `CLOUDFLARE_ACCOUNT_ID` に公開先のアカウント ID を設定して実行します。

コマンドの全オプションと GitHub Actions での自動デプロイは、[packages/cli/README.md](../packages/cli/README.md)（英語）にあります。
