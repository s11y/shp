# 独自ドメインを付ける

stagekit の公開ページを `https://links.example.com` のような自分のドメインで開けるようにする手順です。ゲートウェイのダッシュボードにも同じ方法で付けられます。先に「[デプロイ手順書](deploy.md)」で stagekit を公開しておいてください。

ドメインの状況に合わせて、始めるところを選びます。

| 今の状況 | 始めるところ |
|---|---|
| ドメインを持っていない | [ドメインを新しく取る](#ドメインを新しく取る) |
| ほかの会社で取ったドメインがある | [持っているドメインを Cloudflare につなぐ](#持っているドメインを-cloudflare-につなぐ) |
| Cloudflare の **Domains** に **Active** と出ているドメインがある | [公開ページに付ける](#公開ページに付ける) |

Cloudflare の画面は、公開に使ったアカウントで開いてください。別のアカウントにあるドメインは付けられません。

## ドメインを新しく取る

Cloudflare で取ると、ネームサーバーの設定が要りません。ドメインの料金は年ごとにかかります。

次のドメインは Cloudflare では取れません。お名前.com やムームードメインなど、ほかの会社で取ってから「[持っているドメインを Cloudflare につなぐ](#持っているドメインを-cloudflare-につなぐ)」に進んでください。

- `.jp` や `.co.jp` など、[取り扱い一覧](https://www.cloudflare.com/tld-policies/)に無いもの
- `カフェ.com` のような日本語のドメイン

Cloudflare で取る手順は次のとおりです。

1. Cloudflare アカウントのメールアドレスを確認済みにします。確認が済んでいないと購入できません。
2. ダッシュボードで [Register domains](https://dash.cloudflare.com/?to=/:account/registrar/register) を開きます。
3. 欲しい名前を入力し、**Search** を押します。
4. 取りたいドメインの **Purchase** を押します。
5. 年数を選び、連絡先を半角の英数字で入力します。
6. 支払い方法を選び、**Complete purchase** を押します。
7. 登録者のメールアドレスに確認のメールが届いたら、リンクを開いて確認します。確認しないと、ドメインが止められることがあります。

[Domains](https://dash.cloudflare.com/?to=/:account/domains/overview) でドメインが **Active** になったら、「[公開ページに付ける](#公開ページに付ける)」に進みます。

画面が違うときは、[Cloudflare の購入手順（英語）](https://developers.cloudflare.com/registrar/get-started/register-domain/)を見てください。

## 持っているドメインを Cloudflare につなぐ

ドメインの契約は今の会社に残したまま、DNS の管理だけを Cloudflare に移します。

> [!WARNING]
> そのドメインでサイトやメールを使っている場合、DNS レコードが足りないまま切り替えると、サイトが開かなくなったりメールが届かなくなったりします。手順 3 で必ず見比べてください。

1. ダッシュボードで [Domains](https://dash.cloudflare.com/?to=/:account/domains/overview) を開き、**Onboard a domain** を押します。
2. `example.com` のように、サブドメインを付けない名前を入力します。DNS レコードは自動で読み取る方法を選び、プランを選びます。Free で足ります。
3. 読み取られた DNS レコードを、今の会社の DNS 設定と見比べます。自動の読み取りは漏れることがあります。足りないものは追加してください。メールを使っているなら、`MX` と `TXT` を特に確かめます。
4. 今の会社の管理画面で、DNSSEC が有効なら無効にします。有効なまま次に進むと、ドメインにつながらなくなることがあります。
5. 同じ管理画面で、ネームサーバーを Cloudflare に表示された 2 つに置き換えます。元のネームサーバーは残しません。
6. Cloudflare の **Domains** で、ドメインが **Active** になるまで待ちます。最大で 24 時間ほどかかります。Active になると、Cloudflare から知らせのメールが届きます。

画面が違うときは、[Cloudflare の追加手順（英語）](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)を見てください。

## 公開ページに付ける

1. 公開ページに使うホスト名を決めます。`links.example.com` のようなサブドメインでも、`example.com` そのものでもかまいません。ほかのサイトで使っているホスト名は選ばないでください。
2. Cloudflare でドメインを選び、**DNS** の **Records** を開きます。決めたホスト名のレコードが無いことを確かめます。使っていないレコードが残っていたら消します。
3. `shp` を置いたフォルダーで、次のコマンドを実行します。`links.example.com` は決めたホスト名に替えます。

   ```sh
   pnpm shp domain add stagekit links.example.com
   ```

4. `https://links.example.com` を開き、公開ページが出ることを確かめます。

DNS レコードと HTTPS の証明書は Cloudflare が作ります。自分で追加する必要はありません。

> [!IMPORTANT]
> ドメインを付けると、元の `stagekit.<サブドメイン>.workers.dev` の URL は開けなくなります。プロフィール欄などに元の URL を貼っているなら、新しい URL に貼り替えてください。証明書ができるまでの数分は、どちらの URL でも開けないことがあります。

古い版の shp でドメインを付けた場合は、元の URL がまだ使えます。[新しい版にする](deploy.md#新しい版にする)手順で更新すると、開けなくなります。

## ゲートウェイに付ける

メンバーの追加などに使うダッシュボードも、`gateway` という名前を指定すると自分のドメインに移せます。公開ページとは別のホスト名を選びます。

```sh
pnpm shp domain add gateway gateway.example.com
```

`https://gateway.example.com` を開き、ログインできることを確かめます。元の `gateway.<サブドメイン>.workers.dev` は開けなくなります。

`--domain` で始めた場合は、ダッシュボードがすでに `gateway.<ドメイン>` にあるので、この手順は要りません。

## 確認する、外す

```sh
pnpm shp domain list
pnpm shp domain remove links.example.com
```

`list` は付けたドメインの一覧を表示します。`remove` は公開ページやゲートウェイからドメインを外します。最後のドメインを外すと、`workers.dev` の URL がまた使えるようになります。ドメインの契約は残ります。

## うまくいかないとき

- **`already has a DNS record` と出る。** そのホスト名には DNS レコードがあります。元のサイトを守るため、何も変えずに止まっています。使っていないレコードなら、**DNS** の **Records** で消してからもう一度実行します。使っているなら、別のホスト名にします。
- **`is already a Custom Domain of the Worker` と出る。** そのホスト名は、同じアカウントの別の Worker が使っています。別のホスト名にするか、その Worker から外します。
- **`Could not check whether` や `wrangler deploy` のエラーで止まる。** ドメインが公開先と同じアカウントにあり、**Active** になっているかを確かめます。直したら、同じコマンドをもう一度実行します。
- **`is under the apps domain` と出る。** `--domain` で始めた場合、そのドメインの下のホスト名は付けられません。`stagekit.<ドメイン>` がすでに使えます。
- **コマンドは成功したのに、ページが開かない。** 証明書ができるまで時間がかかることがあります。少し待ってから開き直してください。
- **いつまでも Active にならない。** ネームサーバーが Cloudflare の表示と 1 文字も違わないか、元のネームサーバーが残っていないかを確かめます。
