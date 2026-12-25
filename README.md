# XRift LANディスプレイ

同じLANにあるMacの画面を、自分のXRiftに表示するバーチャルディスプレイアイテムです。既定でHTTPSと個人用リンクを使います。共有するのは映像だけで、視聴は1端末です。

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
    viewerPage -->|個人用リンクをコピーしてPair| xriftItem
  end

  macServer -->|HTTPSで視聴ページを提供| viewerPage
  macServer <-->|HTTPSで接続情報を交換| xriftItem
  senderPage ==>|WebRTCで映像を直接送信| xriftItem
```

## 普段の使い方

1. 送信Macでサーバーを起動し、Chromeで `http://127.0.0.1:8787` を開きます。**共有する画面を選ぶ** でディスプレイかウィンドウを選びます。
2. 前回のXRiftタブを開いたままなら、アイテムの **Connect** を押します。新しいタブの場合は、登録済みブラウザで **視聴ページ** を開き、**個人用リンクをコピー** してアイテムの **Pair** に貼り付けます。
3. 視聴を終えるには **Disconnect**、Macの共有を終えるには送信ページの **共有を停止** を押します。

起動コマンドは送信Macで実行します。Node.js 22以降が必要です。

```sh
node mac/server.mjs
```

MacにLAN用IPv4アドレスが複数ある場合は、視聴端末と同じネットワークのIPを `--lan-ip 192.168.1.10` のように指定します。

## 初回の設定

1. **証明書を信頼する。** 初回起動で、MacのLAN IPに合わせた証明書が作られます。ターミナルに表示された公開証明書 `cert.pem` を視聴端末に移して信頼します。視聴端末がMacなら、「キーチェーンアクセス」に読み込み、SHA-256フィンガープリントを照合して、SSLを「常に信頼」に設定します。**秘密鍵 `key.pem` は送信Macに保管してください。** [Appleの証明書の手順](https://support.apple.com/ja-jp/guide/keychain-access/kyca11871/mac)
2. **視聴するブラウザを登録する。** 送信Macで画面共有を始めます。視聴端末で、送信ページに表示された `https://<LAN IP>:8787/` を開き、**初回登録コード** の8桁を入力します。次回から同じブラウザでは、ページを開くだけで個人用リンクが表示されます。
3. **XRiftに接続する。** 視聴ページで **個人用リンクをコピー** を押します。XRiftでアイテムの **Pair** を押して貼り付けます。ローカルネットワークへのアクセスを求められたら許可します。

送信時の画面選択で macOS の画面収録権限を求められたら、Chromeに許可してください。

### 登録やリンクを整理する

- **このブラウザの登録を解除** を押すと、視聴ページでの登録を解除します。次に取得する際は8桁コードが必要です。
- XRiftの **Forget** を押すと、現在のXRiftタブが記憶しているリンクを消します。旧 `http://` リンクなどを入れ替えるときに使います。
- 個人用リンクは、送信MacのLANアドレスと `.lan-display-personal-key` が同じ間は使い回せます。パスワードと同様に扱ってください。送信ページの **リンクを手動でコピー** からも取得できます。
- 証明書は `.lan-display-tls/<LAN IP>/` に保存され、有効期間は365日です。有効期限を過ぎて送信サーバーの起動時にエラーが出た場合は、表示された証明書のディレクトリを別の場所に移し、再起動します。IP変更で新しい証明書が生成された場合も、視聴端末で新しい証明書を信頼します。

## スクリーンと画質

- スクリーン上部の **Adjust** から、左右・上下・前後の移動と、縦横比を保った拡大・縮小ができます。**Reset** で初期位置と80%のサイズに戻り、**Done** で閉じます。調整は自分の端末に適用されます。
- PCはクリック、モバイルはタップ、XRはトリガーまたはハンドトラッキングのピンチで操作します。
- 既定の画質は最大4K・24 fps・32 Mbpsです。文字の解像度を優先します。視聴端末の負荷が高いときは、送信ページで1440pか1080pを選んで共有し直せます。実際の受信解像度はスクリーンの右下に表示します。

## 接続できないとき

| 表示とログ | 確認すること |
| --- | --- |
| 証明書エラー | 視聴端末で `https://<LAN IP>:8787/` を開き、今の送信Macの公開証明書が信頼されているか確認します。 |
| `Invalid pairing URL` | 視聴ページの **個人用リンクをコピー** を使い、`#` 以降も含めて貼り付けます。個人用リンク対応前のアイテムが開かれている場合はXRiftを再読み込みします。 |
| `Cannot reach Mac signaling server` | 同じLANに接続しているか、LANの端末間通信が許可されているか、XRiftにローカルネットワーク権限があるかを確認します。 |
| `XRift origin denied` | ターミナルの `origin` を確認します。独自のXRiftオリジンなら `--origin https://…` を指定します。 |
| `XRift session check reached Mac` の後で停止する | XRift側のブラウザコンソールで `[XRift LAN viewer]` を確認します。 |
| `Offer handed to Mac sender` の後で停止する | ターミナルの `Mac sender error` と、送信Macのコンソールの `[XRift LAN sender]` を確認します。 |
| `Answer handed to XRift` の後で `LAN ICE connection timed out` | 送信MacのSTUN（既定はUDP 8787）と、端末間のWebRTC通信を確認します。 |

送信Macのターミナルでは `[XRift LAN]` で絞り込めます。`attempt` は同じ接続試行をブラウザ側と照合するためのIDです。ログを共有する際は、個人用リンクや登録コードを含めないでください。Chromeの権限の説明は公式ガイドを参照できます。 [ChromeのLANアクセスガイド](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)

## 互換設定

普段の個人利用では起動オプションを省略できます。

| オプション | 用途 |
| --- | --- |
| `--tls-cert cert.pem --tls-key key.pem` | 視聴端末が信頼している証明書を使います。証明書のSANには送信MacのLAN IPを含めます。 |
| `--pin-only` | 個人用リンクを無効にし、共有ごとの8桁コードで一時リンクを取得します。 |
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
