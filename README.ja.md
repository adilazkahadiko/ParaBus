# ParaBus

[English](README.md) | **日本語**

Discordの音声を参加者・VCごとに受信し、ミックス・録音・物理出力するWindows向け音声ルーターです。
本線（Main）とCue（試聴）を別のデバイスへ出力でき、物理入力からDiscordへの送信にも対応しています。

ParaBusはDiscord、Elgato（Stream Deck）、Steinberg（ASIO）と提携しておらず、各社の承認を受けていない非公式ソフトウェアです。各名称は各社の商標または登録商標です。
Botの運用・録音前に[運用者向けのプライバシーと保存データの案内](docs/OPERATOR_PRIVACY.ja.md)を確認してください。

> **ベータ版です。** 正式な安定版ではなく、本番運用における信頼性は実証されていません。
> 先に[既知の問題・現場での確認項目](docs/BETA.txt)を確認し、必ず予備の音声経路を用意してください。
> 唯一の送出経路として無検証で使用しないでください。
>
> - beta.6（BUILD 7608a91）を2026-11-19の実イベントで約8時間、約60人・Bot 20台で使用し、Stream Deck操作と録音を行いました。本体は途中で停止せず、録音の取りこぼしは0でした（利用者報告）。beta.10自体の長時間試験は未実施です。
> - メンテナーがbeta.2のWindows ZIP版で実Discordへの接続と音声の送受信を確認しましたが、短時間の試験のみです。
> - Windows 11でスマート アプリ コントロールがオンの場合、同梱の署名のない音声DLLの読み込みが拒否され、起動しないことがあります。2026-10-27にメンテナーのPCでbeta.2を使って確認しました。
> - 状態は **Windows セキュリティ → アプリ & ブラウザー コントロール → スマート アプリ コントロールの設定** で確認できます（[Microsoftの案内](https://support.microsoft.com/ja-jp/windows/security/windows-security/app-browser-control-in-the-windows-security-app)）。現時点でParaBus側の回避策はありません。OSの保護設定は変更しないでください。
> - beta.2ではトレイに「初回導入が必要です」と表示されますが、再導入では解決しません。beta.3以降では、拒否を判定できた場合にアプリ制御によるブロックとして通知します。

![参加者ごとのチャンネルストリップとレベルメーターが並ぶ ParaBus の VC MIX 画面](assets/readme/mix.png)

beta.10候補版の試験（2026-12-07〜08）：VC Bus・GROUPの設定の再起動後の復元、承認の記憶、承認のリセット、参加者ごとのHPF・COMPの保存は、同じZIPを隔離した環境で模擬の参加者を使って確認し、合格しました（実Discordには接続していません）。COMPプリセットの聞こえ方と、MASTER後のOUTメーターは、利用者が実機で確認しました。実際のBot・VCでの復元は未確認です。beta.9の2台PC試験（2026-12-04）も全項目OKでした。[試験記録と範囲](docs/BETA.txt)を参照してください。

beta.12では共通ヘッダーとMIX・ROUTE・STATUS・SESSION・SETUPの全5画面を刷新しました。緊急停止は確認中も操作でき、状態の受信が途絶えると前回値と表示します。MIXでは参加者のバンク表示と固定のMaster欄、ROUTEでは矢印キー操作と確認後のフォーカス復帰、SESSIONでは種類別の録音対象選択とSceneの変更プレビューを使えます。SETUPでは機器一覧を再取得しても利用可能な選択を保持します。
PR #50ではWindows CIと、合成音・無音のテスト出力での録音、Scene、共有CUE、障害時や確認中の安全操作を確認しました。候補ZIPでは隔離した空のBot設定・Mock出力でParaBus.exeの起動、全5画面・SETUPの4タブへの切り替え、通常終了を確認しました。所有者からは、試した範囲で問題は見当たらなかったとの所感がありました。実Discordの送受信、物理音声経路（ASIO/WASAPIの実出力、CUE、SoundGrid/LV1）、録音WAVの聴取、別PC・外部機器との実通信、長時間運用、既存設定の実移行について、個別の確認結果はありません。 [試験記録と範囲](docs/BETA.txt) · [PR #50の試験記録](https://github.com/adilazkahadiko/ParaBus/pull/50)

## できること

- 前回のミックス（VC Bus・GROUPの音量・MUTE・COMP・出力先）を再起動後に復元し、参加者の承認を記憶（リセットボタンあり）。起動時は常にSETUP
- COMPのプリセット（OFF・弱・中・強）をバスごと・参加者ごとに選択、参加者ごとのHPF ON/OFF、LIMITER・GR（ゲインリダクション）の表示、MASTER後のOUTメーター
- Discordの参加者・VC（ボイスチャンネル）ごとの受信とミックス（1 PCあたりRX最大24 Bot・TX最大22 Bot・合計最大24 Bot）
- 参加者ごとのDirect Outを物理出力chへ割り当て
- Main / Cueを別デバイスへ出力、またはMainデバイスの空きchへCueを出力
- ASIO / WASAPIの音声デバイス選択と、物理入力からDiscordへのMONO / STEREO送信
- 選択したMain Outputのch・VC MIX・User / Inputを、トラックごとに48 kHz・32-bit float・mono WAVで録音
- Sceneの変更をプレビューしてから適用し、Recall Safeで保護
- 出力セレクター（切り替え型/足し算型、フェード、長押しで追加/外す、OFF、最大8個）
- TLS・機器ごとの権限・接続コード・IPv4範囲で保護した「別のPCからの操作」
- SETUPの4タブと統合された外部操作設定、ROUTEで分かるセレクターのMUTE状態
- 緊急停止と実行PCのブラウザーからの操作

![参加者ごとの Direct Out を出力chへ割り当てた ParaBus の ROUTE 画面](assets/readme/route.png)

*画面はデモデータ（テスト用の参加者24人・Mock出力）で表示しています。実在のDiscordアカウントは写っていません。*

操作方法は[マニュアル](docs/manual.html)（GitHubでコードとして表示される場合はダウンロードしてブラウザーで開いてください）、
Botの準備は[Discord設定](docs/DISCORD_RX.md)を参照してください。

## ダウンロード

一般利用向けの配布が始まったら、GitHub Releasesで **Public Edition** 表記のZIPを選んでください。RX BotとTX Botは各1台、Discordの同時受信は4人までです。DUPLEX BotはRXとTXの両方の枠を使います。画面上部でEditionを確認できます。下記は従来のbeta.12です。

外部操作（Stream Deckなど）の使い方は[操作マニュアル](docs/manual.html#external-control)を参照してください。

**Windows x64 ベータ版：[v0.1.0-beta.12](https://github.com/adilazkahadiko/ParaBus/releases/tag/v0.1.0-beta.12)**

案内更新: 2026-12-10（日本時間）。

[ParaBus-windows-x64-v0.1.0-beta.12.zip をダウンロード](https://github.com/adilazkahadiko/ParaBus/releases/download/v0.1.0-beta.12/ParaBus-windows-x64-v0.1.0-beta.12.zip) ／
[SHA256SUMS.txt](https://github.com/adilazkahadiko/ParaBus/releases/download/v0.1.0-beta.12/SHA256SUMS.txt)

Node.js・対応ソース・第三者表記を同梱しています。新しい専用フォルダーへ展開してください。

GitHubが表示する「Source code (zip)」は開発用ソースであり、起動用アプリではありません。

beta.12でも同じプラグインを使います。LAN接続・出力セレクターのボタンには[Stream Deckプラグイン v0.2.0](https://github.com/adilazkahadiko/ParaBus-StreamDeck/releases/tag/v0.2.0)が必要です。鍵をWindows DPAPIで保存するため、v0.1.3へ戻すと鍵の入れ直しが必要です。

## 必要環境

- Windows x64と、使用するオーディオ機器のメーカー製ドライバー
- Discord Botと、接続先VCで必要な権限（[設定手順](docs/DISCORD_RX.md)）
- ソースから導入する場合のみ：Node.js 22.23.4以上23未満、Rust、ネイティブビルド環境

Windowsを中心に実機検証を行っています。macOS向けの起動・ビルド処理も用意されていますが、
Windowsと同等の実機確認状況ではありません。

## 起動

### Windows用ZIP

新しい専用フォルダーへ展開し、同梱ファイルをすべて同じ場所に置いてください。Node.jsは同梱済みです。

`ParaBus.exe`を開き、通知領域の「PB」アイコンから操作画面を開きます。
SmartScreenが出たら、取得元を確認したうえで「詳細情報」→「実行」を選びます。

<details>
<summary>macOS向け検証パッケージ</summary>

`ParaBus.app`をダブルクリックします。警告が出たら「完了」で閉じ、
システム設定 →「プライバシーとセキュリティ」→「このまま開く」で許可し、もう一度ダブルクリックします。

Apple Developer署名・公証は行っていません。隔離属性の解除は展開フォルダー内だけで、
Gatekeeper全体は無効化しません。

</details>

取得元が不明なファイルは実行せず、OS全体の保護を無効化しないでください。
既存の運用フォルダーへ上書きしないでください。

### ソースから起動

[ソースからの導入](docs/SOURCE_RELEASE.md#ソースからの導入)を実行してから、
`start-router.cmd`（Windows）または`start-router.command`（macOS）で起動します。

### Botの接続と終了

Botは起動時に未接続で待機します。SETUPでBotを設定し、対象Botの「接続」を押してください。

終了は実行PCの **SETUP → アプリ・データ → ParaBus を終了** です。設定ロックがOFFで、FAULT状態ではなく、録音停止および保存が完了している必要があります。
ブラウザーのタブを閉じるだけでは終了せず、LAN接続した別PCからは終了できません。

## 更新

beta.12はbeta.11と同じ依存パッケージ、音声native、Node.js 22.23.4を使います。

設定と`.env`は、既定ではアプリのフォルダーに保存されます。新しい版を新しいフォルダーへ展開すると、
Bot一覧は空の状態から始まり、前のフォルダーの設定は自動的には引き継がれません。
WindowsのTokenは暗号化して`.env`に保存します。別のPCや別のWindowsアカウントへ設定をコピーした場合は、Tokenを入力し直してください。
設定・録音をバックアップする場合は、暗号化された本人専用の場所で保護してください。
beta.11からbeta.12へは、以下の書き出し・読み込みでBot設定だけを移します。.envや設定ファイルを手動コピーしません。元の運用フォルダーは保持してください。

前後の版に以下の書き出し・読み込み機能がある場合は、実行PCの画面からBot設定を引き継げます。

1. 前の版の **SETUP → Bot → BOTS** で **Bot設定を書き出し（Tokenなし）** を選びます。
   書き出したJSONにはBot名・役割・Server / VC IDが含まれますが、Tokenは含まれません。公開しないでください。
   保存済みTokenは再表示できないため、各BotのTokenはご自身の安全な保管先から用意してください。
2. 録音停止・保存完了後に前の版を終了し、新しい版を新しい専用フォルダーへ展開します。
   既存の運用フォルダーへ上書きしないでください。
3. 新しい版を開き、**SETUP → Botタブ → Bot設定を読み込み** で書き出したJSONを選び、編集一覧の置換を確認します。
   読み込みだけでは保存もBot接続も行われません。
4. 各Botの **詳細** を開いてTokenを入れ直し、役割とServer / VC IDを確認して **設定を保存** を押します。
   準備ができたら、各Botの **接続** を明示的に押します。

この書き出しで引き継ぐのはBot設定だけです。Token・Scene・音声デバイス・経路・外部操作の機器/鍵・LAN設定・PORTなどの
アプリ設定は含まれず、作り直します。保存したミックスの状態と承認の記憶も新しいフォルダーでは空から始まるので、参加者を承認し直してください。デバイスと経路は[マニュアル](docs/manual.html)に沿って設定し直し、
デバイスを開始する前にモニター音量を下げてください。
この手順は既定の保存先を前提としており、`.env`やほかの設定ファイルの手動コピーは行いません。

## セキュリティと不具合報告

- Token・実設定・録音・ログを公開しないでください。
- LANからの操作画面は信頼できるネットワーク内だけで使用し、インターネットへポート転送しないでください。
- 不具合報告には版・OS・機器・再現手順・発生時刻を添えてください。
  機密情報を含む可能性がある報告は公開Issueには書かず、[SECURITY.mdの手順](SECURITY.md#脆弱性の報告)に従い、
  **Security → Report a vulnerability** から非公開で報告してください。
- 診断データが必要な場合はSupport Bundleを使います。中身を確認してから共有し、
  実行フォルダー全体・設定原本・録音は添付しないでください。

## 開発者向け

依存関係のインストールでは外部コードが実行されます。運用中のフォルダーでは実行せず、専用の開発環境を使用してください。
導入・ネイティブビルドは[ソースからの導入](docs/SOURCE_RELEASE.md#ソースからの導入)、
ASIO対応は[ASIOビルド](docs/ASIO_BUILD.md)、Linuxは[Linux開発環境](docs/LINUX_DEV.md)を参照してください。

| 場所 | 内容 |
| --- | --- |
| `services/` | 操作画面・音声処理・Discord接続 |
| `packages/` | プロセス間通信などの共通コード |
| `crates/` | Rust製の管理・音声処理・Windowsランチャー |
| `tests/` | 自動テスト、模擬データ、負荷検証 |
| `tests/core-ipc/` | Rustとの結合テスト |
| `scripts/`・`release/release-manifest.json` | 起動・ビルド・配布対象の管理 |
| `docs/` | 利用手順・ベータの制限・ライセンス資料 |

```powershell
npm.cmd run typecheck      # TypeScriptの型チェック
npm.cmd test               # 通常の自動テスト（Rust結合テストは別）
npm.cmd run test:rust      # Rustの単体テスト
npm.cmd run test:core-ipc  # Rustをビルドして結合テスト
```

負荷試験・明示的な実機試験は通常テストには含めません。
内部のパッケージ名や設定キーには旧称DBRが残っています。既存設定との互換性のため、
表示を整える目的だけで一括変更しないでください。

## 開発でのAI利用

ParaBusはバイブコーディングで作られています。コード・テスト・文書のほぼすべてを、
作者の指示のもとAIコーディングエージェント（Codex・Claude Code）が書いています。
作者は目的の決定・実機での動作確認・公開の判断を行っていますが、
専門の音声・セキュリティエンジニアのように全行をレビューしてはいません。

本番運用で使用する前に、予備の音声経路を用意し、ご自身でもコードを確認してください。
不具合報告や修正の提案は歓迎します。

## ライセンス

Copyright (C) 2026 ParaBus contributors.

本体は[GPL-3.0-only](LICENSE)、無保証です。
第三者コードには[それぞれのライセンス](THIRD_PARTY_NOTICES.md)が適用されます。

ParaBus — Developed by Adil Azka<br>
Built with Codex and Claude Code
