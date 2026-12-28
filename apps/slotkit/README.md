# Slotkit

リンクを送って予定を決める日程調整アプリです。shp ゲートウェイの下で、Cloudflare Workers と D1 だけで動きます。相手はログインしません。

- **予約ページ**：空いている時間から相手が選び、その場で決まります。曜日ごとの時間帯、前後に空ける時間、締め切りを決められます。
- **候補を出して聞く**：候補を選んでリンクを送り、○ △ × を集めて、主催者が決めます。
- **カレンダー連携**：Google カレンダーなどの iCal の URL を登録すると、予定がある時間が候補から消えます。決まった予定は、購読用の URL で自分のカレンダーに表示できます。
- **Google カレンダーにつなぐ（任意）**：決まった予定を Google カレンダーにすぐ書き込み、取り消すと消します。選んだカレンダーに予定がある時間は、候補から消えます。[準備](#google-カレンダーとつなぐ任意)が必要です。
- **全員の予定**：Slotkit の管理者は、全員の予約ページと決まった予定を見て、受付を止めたり予定を取り消したりできます。相手の名前とメールアドレスも見えます。誰を管理者にするかは[ゲートウェイで決めます](../../docs/deploy.md#ほかの人にも使ってもらう)。

## 公開する

先に[ゲートウェイを作ります](../../docs/deploy.md)。そのあと、リポジトリの一番上で次を実行します。

```sh
pnpm --filter @slotkit/web build
pnpm shp deploy apps/slotkit
```

`https://slotkit.<サブドメイン>.workers.dev/admin` が管理画面です。

## Google カレンダーとつなぐ（任意）

Slotkit を公開した人が Google Cloud で次の準備をすると、管理画面の「カレンダー連携」に「Google カレンダーとつなぐ」が出ます。準備しなければ、何も変わりません。

1. [Google Cloud コンソール](https://console.cloud.google.com/)でプロジェクトを作ります。
2. 「API とサービス」の「ライブラリ」で **Google Calendar API** を検索し、有効にします。
3. 「OAuth 同意画面」を設定します。
   - アプリ名は「Slotkit」など、メールアドレスは自分のものを入れます。
   - 対象（ユーザーの種類）は「外部」を選びます。
   - 公開ステータスを「本番環境」にします。「テスト」のままだと、接続は 7 日で切れます。
4. 「認証情報」で、種類が「ウェブ アプリケーション」の OAuth クライアント ID を作り、承認済みのリダイレクト URI に `https://slotkit.<サブドメイン>.workers.dev/admin/calendars/google` を登録します。1 文字でも違うとつながりません。独自ドメインを使うときは `https://slotkit.<ドメイン>/admin/calendars/google` です。
5. Slotkit を公開したあと、リポジトリの一番上で次を実行し、聞かれたらクライアント ID とクライアント シークレットを貼り付けます。

```sh
pnpm exec wrangler secret put GOOGLE_CLIENT_ID --name shp-slotkit
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET --name shp-slotkit
```

- つなぐときに、Google が「確認されていないアプリ」の画面を出すことがあります。自分で作ったクライアントなら、「詳細」から進めます。
- 手元の `*.localhost` では動かない見込みです。Google のリダイレクト URI の決まりで例外になるのは `localhost` だけです。

Slotkit が Google に求める権限は 3 つです。「Slotkit」という名前のカレンダーを作ってそこに書くこと、予定がある時間を読むこと（予定の中身は読みません）、カレンダーの一覧を読むことです。接続を解除しても、「Slotkit」カレンダーと書き込んだ予定は Google に残ります。

## 手元で動かす

```sh
pnpm install
pnpm --filter @slotkit/web local:setup
pnpm --filter @slotkit/web local
```

`local:setup` が最後に表示する URL を開いて管理者を作ると、`http://slotkit.apps.localhost:8787/admin` を使えます。

## 知っておくこと

- メールは送りません。相手には、予定を確認して取り消せる URL を画面で渡します。
- 日時は日本時間だけを扱います。
- 登録した iCal のカレンダーと Google カレンダーは、最大 5 分前に読み込んだ内容を使います。予約を確定するときは 30 秒より古ければ読み直します。読み込めないときは、前回の内容で空きを計算し、管理画面に知らせます。
- カレンダーに書き込むのは、Google カレンダーをつないだときの「Slotkit」カレンダーだけです。書き込めなかった予定は、10 分ごとにやり直します。購読した予定が反映される早さは、カレンダーアプリによって変わります。
