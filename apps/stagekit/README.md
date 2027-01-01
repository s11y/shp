# stagekit

SNS やショップへのリンクを 1 ページにまとめるアプリ（link-in-bio）です。shp ゲートウェイの下で、Cloudflare Workers、D1、R2 だけで動きます。ページを見る人はログインしません。

- **ページの編集**：リンク、リンクのグループ、見出し、テキスト、画像スライド、写真ギャラリー、よくある質問、地図、ブログの新着記事、動画や音楽を好きな順に並べ、プレビューで確かめながら編集できます。
- **トップ写真**：ページの一番上に大きな写真を置き、キャッチコピーとボタンを重ねられます。
- **見た目**：テーマ、フォント、ボタンの形、リンクの色、リンクに付ける SNS などのアイコン、背景画像を選べます。
- **予約公開**：コンテンツごとに、表示を始める日時と終える日時を決められます。
- **閲覧数とクリック数**：日ごとの閲覧数と、その流入元と端末の内訳、リンクごとのクリック数を確認できます。期間は 7 日から全期間まで選べ、CSV でダウンロードできます。保存するのは 1 時間ごとの件数だけです。
- **外部計測**：Google Analytics と Meta ピクセルの ID を入れると、公開ページの閲覧をそれぞれのサービスで計測できます。リンクに UTM パラメータを付けることもできます。最初はどれもオフです。
- **複数人での編集**：stagekit を使えるメンバーは、全員が公開ページを編集できます。メンバーは[ゲートウェイで追加します](../../docs/deploy.md#ほかの人にも使ってもらう)。

画面は [shp-app.com/stagekit](https://shp-app.com/stagekit/) で見られます。

## 公開する

画像を R2 に保存するので、Cloudflare のダッシュボードで R2 を有効にしておきます。先に[ゲートウェイを作ります](../../docs/deploy.md)。そのあと、リポジトリの一番上で次を実行します。

```sh
pnpm --filter @stagekit/web build
pnpm shp deploy apps/stagekit
```

`https://stagekit.<サブドメイン>.workers.dev` が公開ページ、`/admin` を付けた URL が管理画面です。

公開ページに自分のドメインを付ける手順は「[独自ドメインを付ける](../../docs/domain.md)」にあります。

## 手元で動かす

```sh
pnpm install
pnpm --filter @stagekit/web local:setup
pnpm --filter @stagekit/web local
```

`local:setup` が最後に表示する URL を開いて管理者を作ると、`http://stagekit.apps.localhost:8787/admin` を使えます。公開ページは `http://stagekit.apps.localhost:8787/` です。
