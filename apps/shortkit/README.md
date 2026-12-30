# shortkit

URL を短縮するアプリです。shp ゲートウェイの下で、Cloudflare Workers と D1 だけで動きます。リンクを開く人はログインしません。

- **短縮URL**：`https://<ホスト名>/好きな文字` を作ります。文字を指定しなければ、6 文字が自動で決まります。
- **リンク元の変更**：短縮URLはそのままで、リンク元だけを後から変えられます。
- **クリック数**：全部の回数と、過去 30 日の 1 日ごとの回数を確認できます。
- **全員のリンク**：shortkit の管理者は、全員のリンクを見て、リンク元を変えたり削除したりできます。メンバーが扱えるのは自分のリンクだけです。誰を管理者にするかは[ゲートウェイで決めます](../../docs/deploy.md#ほかの人にも使ってもらう)。

## 公開する

先に[ゲートウェイを作ります](../../docs/deploy.md)。そのあと、リポジトリの一番上で次を実行します。

```sh
pnpm --filter @shortkit/web build
pnpm shp deploy apps/shortkit
```

`https://shortkit.<サブドメイン>.workers.dev/admin` が管理画面です。

## 短いドメインを付ける

ドメインを持っていれば、短縮URLだけを短いドメインにできます。ドメインの準備は「[独自ドメインを付ける](../../docs/domain.md)」と同じです。

```sh
pnpm shp domain add shortkit s.example.com --public
```

管理画面の URL は変わりません。管理画面にも自分のドメインを付けるときは、`--public` を付けずに別のホスト名を渡します。

```sh
pnpm shp domain add shortkit shortkit.example.com
```

- `--public` を付けたドメインでは、ログインできません。`/admin` を開くと、管理画面のドメインに移ります。
- 管理画面に出る短縮URLは、`--public` を付けたドメインになります。2 つ以上あるときは、名前順で最初のものです。無ければ、管理画面と同じドメインになります。
- `--workers-dev` で始めた場合、`--public` を付けずにドメインを付けると、元の `workers.dev` の URL は開けなくなります。そこで配った短縮URLも使えなくなるので、配る前に付けてください。

## 手元で動かす

```sh
pnpm install
pnpm --filter @shortkit/web local:setup
pnpm --filter @shortkit/web local
```

`local:setup` が最後に表示する URL を開いて管理者を作ると、`http://shortkit.apps.localhost:8787/admin` を使えます。短縮URLは `http://s.apps.localhost:8787/<文字>` です。

## 知っておくこと

- リンクの文字は、半角の英数字とハイフンで 40 文字までです。大文字と小文字は区別しません。`admin` と `assets` は使えません。
- 一度作ったリンクの文字は変えられません。削除すると、同じ文字で作り直せます。クリック数は引き継ぎません。
- リンク元にできるのは、`http` か `https` の URL です。`https://` を省くと、自動で付けます。
- 短縮URLに付けた `?` 以降は、リンク元に引き継ぎません。
- クリック数には、ボット、ブラウザの先読み、`HEAD` リクエストを含めません。同じ人が何度開いても、そのたびに数えます。
- クリックについて保存するのは、1 時間ごとの回数だけです。
- 日ごとの回数は、日本時間で区切ります。
