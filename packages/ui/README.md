# @shp/ui

ゲートウェイと各アプリの管理画面で使う、共通の見た目と部品です。新しい画面は、ここにある部品を組み合わせて作ります。

- [src/index.tsx](src/index.tsx)：ボタン、入力欄、カード、一覧、パンくず、サイドバーなどの React 部品
- [src/date-time.tsx](src/date-time.tsx)：月のカレンダーと、日時の入力欄。ブラウザの `type="datetime-local"` などは使いません
- [src/add-menu.tsx](src/add-menu.tsx)：追加できるものをアイコンで並べるメニュー
- [src/color-field.tsx](src/color-field.tsx)：色の入力欄。押すと、色を選ぶパネル（[src/color-panel.tsx](src/color-panel.tsx)）が開きます。ブラウザの `type="color"` は使いません
- [src/confirm.tsx](src/confirm.tsx)：削除など、元に戻せない操作の前に出す確認のダイアログ。ブラウザの `confirm()` の代わりに使います。ボタンで開くなら `ConfirmDialog`、それ以外は `AlertDialog` です
- [src/copy.tsx](src/copy.tsx)：文字、URL、画像をコピーするボタン
- [src/line-chart.tsx](src/line-chart.tsx)：日ごとや月ごとの数の折れ線グラフ
- [src/qr-code.tsx](src/qr-code.tsx)：QRコードのカード。色を変えたり、中央にSNSのロゴ、文字、画像を、下にキャプションを入れたりして、画像としてダウンロードやコピーができます。`initialBrand` を渡すと、SNSのロゴを最初から選んでおけます
- [src/brand-logos.ts](src/brand-logos.ts)：QRコードの中央に入れられるSNSのロゴ
- [src/flash.tsx](src/flash.tsx)：「保存しました」のような、画面の下に出る通知
- [src/unsaved.ts](src/unsaved.ts)：フォームに未保存の変更があるかを返す `useUnsaved`。変更がない間、保存ボタンを `disabled` にします
- [src/ui.css](src/ui.css)：色、文字、余白。色は `--ui-ink` のような変数で使います

## 使い方

```tsx
import { Button, Card, TextField } from "@shp/ui";

<Card title="基本情報">
  <TextField name="title" label="タイトル" hint="相手に見えます" required />
  <Button type="submit" variant="primary">保存する</Button>
</Card>
```

スタイルは、アプリの CSS の先頭で `@import "@shp/ui/ui.css";` と読み込みます。全ページを共通の見た目にするアプリでは、`<body>` に `ui-root` クラスを付けます。

短い名前だけでは伝わらないときは、`Card` と入力欄の `info` に説明を渡します。名前の横に「i」のマークが付き、押すと説明が出ます。

画面の中心になる一覧が空のときは、`EmptyState` で、空であることと最初の1件を追加するボタンを見せます。小さな欄なら、1行だけの `Empty` で足ります。

カレンダーの日付のように、ボタンに見えない操作部品は `<Button variant="bare">` で作り、見た目はアプリの CSS に書きます。

## 独自の部品を作ると、テストが失敗します

`pnpm --filter @shp/ui test` は、全アプリのコードを調べます。生の `<button>` や `<select>`、ブラウザの `confirm()` や `alert()`、色の直書き、独自のフォント指定を見つけると、場所と直し方を表示して失敗します。

必要な部品がないときは、アプリ側ではなくここに足してください。stagekit の公開ページは、テーマごとに見た目が変わるので対象外です。
