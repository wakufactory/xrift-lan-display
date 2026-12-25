# XRift LANディスプレイ

同じLANにあるMacの画面を、自分のXRiftに表示するバーチャルディスプレイアイテムです。既定でHTTPSと繰り返し使えるペアリングリンクを使います。共有するのは映像だけで、視聴は1端末です。

## 構成

```mermaid
flowchart LR
  subgraph sender[送信Mac]
    senderPage["送信ページ（Chrome）<br/>http://127.0.0.1:8787"]
    macServer["LANディスプレイのサーバー<br/>node mac/server.mjs"]
    senderPage <-->|接続情報| macServer
  end

  subgraph viewer[XRiftを開く端末]
    viewerPage["視聴ページ<br/>https://192.168.1.10:8787/（例）"]
    xriftItem[バーチャルディスプレイアイテム]
    viewerPage -->|ペアリングリンクをコピーしてPair| xriftItem
  end

  macServer -->|HTTPSで視聴ページを提供| viewerPage
  macServer <-->|HTTPSで接続情報を交換| xriftItem
  senderPage ==>|WebRTCで映像を直接送信| xriftItem
```

## 普段の使い方

1. 送信Macでサーバーを起動し、Chromeで `http://127.0.0.1:8787` を開きます。**共有する画面を選ぶ** でディスプレイかウィンドウを選びます。
2. 一度ペアリングしたブラウザでXRiftを開き、アイテムの **Connect** を押します。**Pair** が表示されている場合は、登録済みブラウザで **視聴ページ** を開き、**ペアリングリンクをコピー** して貼り付けます。
3. 視聴を終えるには **Disconnect**、Macの共有を終えるには送信ページの **共有を停止** を押します。

起動コマンドは送信Macで実行します。Node.js 22以降が必要です。

```sh
node mac/server.mjs
```

MacにLAN用IPv4アドレスが複数ある場合は、視聴端末と同じネットワークのIPを `--lan-ip 192.168.1.10` のように指定します。

サーバーを再起動したら、送信ページでもう一度画面共有を開始します。LANアドレスとペアリングリンクが同じなら、XRiftで **Connect** を押して再接続できます。独自の証明書を使っている場合は、再起動時も同じ `--tls-cert` と `--tls-key` を指定します。

## 初回の設定

1. **視聴ページを開く。** 送信Macで画面共有を始めます。視聴端末のChromeで、送信ページに表示された `https://<LAN IP>:8787/` を開きます。証明書の警告が出た場合は、[証明書の設定](#証明書の設定)を参照してください。
2. **視聴するブラウザを登録する。** 視聴ページで **初回登録コード** の8桁を入力します。次回から同じブラウザでは、ページを開くだけでペアリングリンクが表示されます。
3. **XRiftに接続する。** 視聴ページで **ペアリングリンクをコピー** を押します。XRiftでアイテムの **Pair** を押して貼り付けます。ローカルネットワークへのアクセスを求められたら許可します。

送信時の画面選択で macOS の画面収録権限を求められたら、Chromeに許可してください。

### 登録やリンクを整理する

- **このブラウザの登録を解除** を押すと、視聴ページでの登録を解除します。次に取得する際は8桁コードが必要です。
- ペアリングリンクは、XRiftを開いているブラウザの `localStorage` に保存されます。同じブラウザで同じXRiftサイトを開き直しても **Connect** で再接続できます。**Forget** で保存したリンクを消せます。ブラウザが保存を制限している場合は、開いているタブの間だけ記憶します。
- ペアリングリンクは、送信MacのLANアドレスと `.lan-display-personal-key` が同じ間は使い回せます。パスワードと同様に扱ってください。送信ページの **リンクを手動でコピー** からも取得できます。

## 証明書の設定

### 警告から一時的に続行する

既定では、初回起動時に送信MacのLAN IPに合わせた自己署名証明書を作ります。Chromeに「この接続ではプライバシーが保護されません」と出たら、送信ページと同じLANアドレスであることを確認し、**詳細設定** からそのアドレスに進むリンクを押します。これで証明書をインストールせずに使えます。視聴ページで続行したあと、同じChromeプロファイルでXRiftを開いてペアリングします。警告から続行できない場合や毎回の警告を避けたい場合は、以下の手順で証明書を登録します。 [自己署名証明書でのローカル接続例](https://developers.meta.com/vr/documentation/iwsdk/guides/02-testing-experience/)

### Android版Chromeで使う証明書をインストールする

Androidの **CA 証明書** として登録できるように、送信Macで `mkcert` を使ってローカルCAと、そのCAが発行したサーバー証明書を作ります。既定の `cert.pem` はサーバー証明書です。 [mkcertのモバイル端末向け手順](https://github.com/FiloSottile/mkcert#mobile-devices)

1. 送信Macでこのリポジトリのディレクトリを開き、次のコマンドを実行します。`192.168.1.10` は実際の送信MacのLAN IPに置き換えてください。

   ```sh
   brew install mkcert
   xrift_lan_ip=192.168.1.10
   xrift_tls_dir="$PWD/.lan-display-tls/android"
   mkdir -p "$xrift_tls_dir"
   CAROOT="$xrift_tls_dir" mkcert -cert-file "$xrift_tls_dir/cert.pem" -key-file "$xrift_tls_dir/key.pem" "$xrift_lan_ip"
   openssl x509 -in "$xrift_tls_dir/rootCA.pem" -outform DER -out "$xrift_tls_dir/rootCA.cer"
   ```

2. `.lan-display-tls/android/rootCA.cer` だけをAndroid端末にコピーします。秘密鍵の `rootCA-key.pem` と `key.pem` は送信Macに保管してください。
3. Androidの **設定** → **セキュリティとプライバシー** → **セキュリティの詳細設定** → **暗号化と認証情報** → **証明書のインストール** → **CA 証明書** を開き、`rootCA.cer` を選びます。設定名は機種やAndroidのバージョンによって異なります。 [Androidの証明書設定](https://support.google.com/pixelphone/answer/2844832?hl=ja)
4. 実行中のサーバーを停止し、同じターミナルで次のコマンドで起動します。Android版Chromeで視聴ページを開き、警告が出ずに表示されることを確認します。 [Chromeのローカル証明書の扱い](https://chromium.googlesource.com/chromium/src/+/main/net/data/ssl/chrome_root_store/faq.md#how-does-the-chrome-certificate-verifier-consider-local-trust-decisions)

   ```sh
   node mac/server.mjs --lan-ip "$xrift_lan_ip" --tls-cert "$xrift_tls_dir/cert.pem" --tls-key "$xrift_tls_dir/key.pem"
   ```

MacのLAN IPが変わったら、同じ `xrift_tls_dir` を使って新しいIPのサーバー証明書を発行します。同じCAを使っている間は、Androidへの再インストールは不要です。

### macOSで既定の証明書を信頼する

ターミナルに表示された公開証明書 `cert.pem` を視聴端末の「キーチェーンアクセス」に読み込みます。SHA-256フィンガープリントを照合して、SSLを「常に信頼」に設定します。秘密鍵 `key.pem` は送信Macに保管してください。 [Appleの証明書の手順](https://support.apple.com/ja-jp/guide/keychain-access/kyca11871/mac)

既定の証明書は `.lan-display-tls/<LAN IP>/` に保存され、有効期間は365日です。有効期限が過ぎたら、ターミナルに表示された証明書のディレクトリを別の場所に移してサーバーを再起動します。IP変更でも新しい証明書が作られます。視聴端末で新しい証明書を信頼し直してください。

## スクリーンと画質

- スクリーン上部の **Adjust** で、左右・上下・前後の移動と、縦横比を保った拡大・縮小ができます。**Y rotation** の **−／＋** はスクリーンの中心を通るY軸を基準に、1回につき3度ずつ回転します。調整はブラウザの `localStorage` に保存され、同じブラウザでXRiftを開き直すと復元されます。**Reset** で初期位置・サイズ80%・角度0度に戻し、**Done** でパネルを閉じます。
- PCはクリック、モバイルはタップ、XRはトリガーまたはハンドトラッキングのピンチで操作します。
- 既定の画質は最大4K・24 fps・32 Mbpsです。文字の解像度を優先します。視聴端末の負荷が高いときは、送信ページで1440pか1080pを選んで共有し直せます。実際の受信解像度は操作バーの右端に表示します。

## 接続できないとき

| 表示とログ | 確認すること |
| --- | --- |
| `TLS handshake failed` と `CERTIFICATE_UNKNOWN` | XRiftを開いているブラウザで視聴ページを直接開き、[警告から続行するか証明書を登録](#証明書の設定)してから再接続します。起動ログの `Certificate SHA-256` を比較すると、再起動前と同じ証明書か確認できます。 |
| `Invalid pairing URL` | 視聴ページの **ペアリングリンクをコピー** を使い、`#` 以降も含めて貼り付けます。古いバージョンのアイテムが開かれている場合はXRiftを再読み込みします。 |
| `Cannot reach Mac` | アイテムに表示されたURLを同じブラウザで直接開きます。証明書の警告、XRiftのローカルネットワーク権限、LANの端末間通信を確認します。 |
| `Start screen sharing on Mac` | XRiftからMacへ到達しています。送信ページで画面共有を開始してから再接続します。 |
| `XRift origin denied` | ターミナルの `origin` を確認します。独自のXRiftオリジンなら `--origin https://…` を指定します。 |
| `XRift session check reached Mac` の後で停止する | XRift側のブラウザコンソールで `[XRift LAN viewer]` を確認します。 |
| `Offer handed to Mac sender` の後で停止する | ターミナルの `Mac sender error` と、送信Macのコンソールの `[XRift LAN sender]` を確認します。 |
| `Answer handed to XRift` の後で `LAN ICE connection timed out` | 送信MacのSTUN（既定はUDP 8787）と、端末間のWebRTC通信を確認します。 |

送信Macのターミナルでは `[XRift LAN]` で絞り込めます。`attempt` は同じ接続試行をブラウザ側と照合するためのIDです。ログを共有する際は、ペアリングリンクや登録コードを含めないでください。Chromeの権限の説明は公式ガイドを参照できます。 [ChromeのLANアクセスガイド](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)

## 互換設定

普段の個人利用では起動オプションを省略できます。

| オプション | 用途 |
| --- | --- |
| `--tls-cert cert.pem --tls-key key.pem` | 視聴端末が信頼している証明書を使います。証明書のSANには送信MacのLAN IPを含めます。 |
| `--pin-only` | 繰り返し使えるペアリングリンクを無効にし、共有ごとの8桁コードで一時リンクを取得します。 |
| `--http` | LAN側をHTTPにします。視聴ページは一時リンクを返し、受け渡しは平文になります。ChromeがXRiftからのLANアクセスを許可する環境向けです。 |

WebXRを使うXRiftページには安全なコンテキストが必要です。送信Macの `127.0.0.1` は同一端末のループバックです。映像はWebRTCで端末間を直接伝送します。 [WebXRの要件](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/requestSession) · [安全なコンテキストの説明](https://developer.mozilla.org/ja/docs/Web/Security/Defenses/Secure_Contexts)

## アイテムの開発と登録

```sh
npm ci
npm run dev
npm run build
xrift check item
```

開発時は `http://localhost:5173` の開発画面でもペアリングできます。別の開発用オリジンは、送信サーバーの `--origin https://viewer.example` で許可します。アイテムをXRiftに登録または更新するときは `xrift upload item` を実行します。
