[简体中文](README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | [Français](README.fr.md) | **日本語** | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="ZeroG ロゴ">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
Google Antigravity のための、ローカルファーストなプレミアム拡張ツールキット。<br>
クォータ、トークン使用量、コンテキスト、セッション、ネイティブエージェントのタスク、アカウント、プロジェクトをひとつのパネルに集約。お好みで Antigravity 自身のウィンドウの中にも表示できます。
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/stargazers"><img src="https://img.shields.io/github/stars/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Stars"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/network/members"><img src="https://img.shields.io/github/forks/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Forks"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/issues"><img src="https://img.shields.io/github/issues/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Issues"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/pulls"><img src="https://img.shields.io/github/issues-pr/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Pull requests"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
</p>

---

## スクリーンショット

すべてのスクリーンショットは、実際の Antigravity データで動作している本物の ZeroG です。アカウント、プロジェクト、会話のタイトル、パス、コミットメッセージはぼかしてあります。

![コントロールセンター](screenshots/en/dashboard.png)

| | |
|---|---|
| ![使用状況](screenshots/en/usage.png)<br>**使用状況**：トークン、キャッシュ、レイテンシ、コスト見積もり | ![コンテキスト](screenshots/en/context.png)<br>**コンテキスト**：ウィンドウの構成、増加、状態 |
| ![クォータ](screenshots/en/quota.png)<br>**クォータ**：残量、消費ペース、枯渇予測 | ![セッション](screenshots/en/sessions.png)<br>**セッション**：検索、整理、分岐、書き出し |
| ![タスクセンター](screenshots/en/tasks.png)<br>**タスクセンター**：ネイティブエージェント、計画、ツール呼び出し | ![アカウント](screenshots/en/accounts.png)<br>**アカウント**：プラン、ヘルスチェック、ワンクリック切り替え |
| ![プロジェクト](screenshots/en/projects.png)<br>**プロジェクト**：会話、トークン、Git コミットのタイムライン | ![プロンプト](screenshots/en/prompts.png)<br>**プロンプト**：シナリオ別テンプレートとプロンプト履歴 |
| ![外観](screenshots/en/appearance.png)<br>**外観**：テーマ、アニメーション、密度、言語 | ![ネイティブ UI](screenshots/en/native-ui.png)<br>**ネイティブ UI**：Antigravity のウィンドウ内のコンポーネント |

## 無重力エフェクト

見た目の良さはおまけです。光のひとつひとつが、あなたの代わりにエージェントを見張っています。ログを見に戻らなくても、入力欄とサイドバーを一目見れば、いま何をしていて、あなたを待っているかどうかが分かります。

![エージェントの作業中、入力欄とサイドバーの会話に彗星の光が走り、入力欄の下のオーブがステップごとに形を変え、承認待ちになると全体が琥珀色に変わる様子](assets/showcase/en/running.gif)

- **彗星の光**：エージェントが作業している間、彗星が入力欄の縁を回り、サイドバーの該当する会話も一緒に光って、経過時間と計画の進み具合を表示します。光は縁の上とそのすぐ外側だけで、入力中の文字には重なりません。
- **琥珀色はあなたの番**：承認が必要なステップで止まると、光とタイマーが琥珀色に変わり、縁がゆっくり呼吸します。複数の会話が同時に動いていても、どれがあなたを待っているか一目で分かります。
- **フェーズオーブ**：入力欄の下にある 9 個の粒子でできた小さな球。エージェントのいまのステップの種類に合わせて形を変え、横には読んでいるファイルや実行中のコマンドが表示されます。

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="フェーズオーブの 9 つの形：思考中、読み取り、検索、編集、コマンド実行、ブラウズ、MCP 呼び出し、計画の更新、あなたを待機中">
</p>
<p align="center"><sub>9 つの形を 6 倍に拡大したもの。各マスの下の小さなオーブが、入力欄の下での実際の大きさ（16 px）です。</sub></p>

| ![配色 5 種](assets/showcase/en/palettes.gif) | ![残量ハロー](assets/showcase/en/quota-halo.gif) |
|---|---|
| **配色 5 種、強さ 3 段階**：星軌、暁、青嵐、墨、または Antigravity のテーマ色。強さは控えめ・標準・強め、速度は 50〜200% で調整できます。 | **残量ハロー**：入力欄の縁の細い線が、選択中のモデルのクォータの残りです（エージェントの作業中は彗星に場所を譲ります）。上辺の中央から両側へ短くなり、半分を切ると暖色に、ほぼ使い切ると赤になります。2 重にもでき、内側が短いクォータ期間、外側が長い期間です。 |

これらのエフェクトは拡張モードの機能です。拡張モードをオンにするとすべて有効になり、設定 → ネイティブ UI でひとつずつオフにできます。システムで動きを減らす設定をオンにしていると、彗星は止まり、縁には静止した色だけが残ります。Antigravity のウィンドウを最小化している間はアニメーションが一時停止します。

<sub>GIF は ZeroG 自身のウィンドウ内コードがリアルタイムに描画したものを録画しています。周りの Antigravity の画面は簡略化した再現で、会話のタイトル、ファイル名、コマンドはすべて例です。</sub>

## 機能

### ZeroG パネル（Antigravity の補助ペイン内）

| ページ | 表示内容 |
|---|---|
| コントロールセンター | 接続状態、アカウントとプラン、現在のモデル、実行中のセッション、クォータ残量とリセットまでのカウントダウン、今日および 7/30 日間のトークン、キャッシュヒット率、最初のトークンまでのレイテンシと出力速度、使用量の推移、アクティビティのヒートマップ、モデルの内訳。カードは並べ替え・非表示が可能 |
| 使用状況 | 入力 / 出力 / 推論 / キャッシュのトークンを 1 時間単位から 1 年単位まで。モデル、セッション、プロジェクト、アカウントでクロスフィルター。呼び出しごとのリクエスト一覧（再試行、キャッシュ切れ、コンテキスト圧縮に印付き）。組み込みの公式価格による 16 通貨でのコスト見積もり。CSV / JSON 書き出し。オプションで複数デバイスの集計 |
| コンテキスト | ウィンドウの使用量、Antigravity 独自のカテゴリ別の構成、増加曲線、最も大きいメッセージ、状態、残りターン数（根拠つき） |
| クォータ | すべてのクォータグループの各ウィンドウとリセットまでの時間、履歴、直近のペースに基づく枯渇予測、残量低下アラート |
| セッション | Antigravity 公式の検索とローカルの全文インデックス、フィルター、スター / ピン留め / アーカイブ、タグとグループ、任意のターンからの分岐、Markdown / JSON 書き出し、一括操作 |
| タスクセンター | 実行中・承認待ち・アイドル状態のネイティブエージェントとサブエージェント。並列タイムライン。エージェントが書いた計画。ツール呼び出しのタイムラインと失敗理由。MCP とバックグラウンドタスク。確認後に公式 API で停止 |
| アカウント | 現在のアカウント、過去に確認したアカウントと最後のクォータ読み取り値、メモとグループ、ヘルスチェック、**ワンクリックでのアカウント切り替え**（Windows。macOS と Linux では実験的）、Antigravity 公式 CLI `agy` による、サインインしていないアカウントのクォータのバックグラウンド読み取り（既定ではオフ）、現在のアカウントのクォータが少なくなったときの提案または残りが最も多い保存済みアカウントへの自動切り替え、アカウントごとのプロキシ、SSH ホストへのサインイン同期 |
| マルチインスタンス | 複数の Antigravity ウィンドウを並べて実行。それぞれに専用のデータフォルダー（`--user-data-dir`）、名前、起動時に開くフォルダー、プロキシ、追加の引数を設定できます。Google のサインインはすべてのインスタンスで共通なので、分けられるのはプロジェクトと設定で、アカウントではありません |
| プロジェクト | ワークスペースごとの会話、トークン、推定コスト、Git コミットと行数、アクティビティのタイムライン |
| プロンプト | 組み込みのシナリオ別テンプレート 10 種、自作テンプレート、`{{variables}}`、プロジェクト専用テンプレート、プロンプト履歴。入力欄に挿入するだけで、代わりに送信することはありません |
| アップデートセンター | GitHub Releases で新しいバージョンを確認、ワンクリック更新、進行状況、更新履歴、ロールバック |
| 設定 | 18 の表示言語、テーマ、アニメーション、密度、トレイ / メニューバーアイコン、ネイティブ UI、エージェントのルール、コマンドラインと MCP、価格と通貨、プライバシー、アップデート、診断、設定のインポート / エクスポートとコピー |

`Ctrl/⌘ + K` で、どこからでもコマンドパレットを開けます。

### Antigravity のウィンドウ内（拡張モード）

各項目には個別のスイッチがあり、エラーが起きると自動でオフになり、オフにすると消えます。

- **入力欄**：クォータの電池アイコンとクォータカード、コンテキストの警告。**残量ハロー**が入力欄の縁に沿ってクォータの残りを描きます。
- **概要パネルのセクション**：現在のタスク、計画とステップごとの軌跡、コンテキスト、サブエージェントの使用量。
- **会話の統計**：Git ブランチと変更、この会話のターン数 / トークン / コスト / 速度、速度グラフ。
- **各返信の下の数値**：モデル、トークン、キャッシュヒット、推定コスト、呼び出しごとのキャッシュの内訳。
- **サイドバーの実行状態**と**実行中アニメーション**：タイマー、計画の進捗、承認待ち、彗星と粒子オーブのエフェクト（強さ 3 段階、配色 5 種）。
- **ウィンドウ内コマンドパレット**（`Ctrl/⌘ + Shift + K`）、モデルメニューのクォータ、タイトルバーのクイック操作と今日の使用量、ウィンドウタイトルの未読数。
- **会話の書き出し**（Markdown / JSON。必要ならツール呼び出しと思考過程も含められます）、**ファイルの右クリックメニュー**、**長い貼り付けをファイルとして保存**、ローカルフォントの選択、カスタムショートカット、カスタム辞書による **Antigravity の UI の翻訳**（12 言語）。

### エージェントのルール（既定ではオフ）

Antigravity のエージェントに 2 つの作業習慣を加えます：「進捗の報告」と「効率的な検索と読み込み」。Antigravity のドキュメントに書かれた方法で、ZeroG 自身のプラグインフォルダー内の `rules/` に書き込み、オフにすると削除します。Antigravity のリクエストと承認には手を加えません。

### コマンドラインと MCP

ZeroG の実行中は、ターミナルの `zerog` コマンドで状態、クォータ、アカウント、使用状況、実行中のタスクを確認でき（`status`、`quota`、`accounts`、`usage`、`tasks`。いずれも `--json` 対応）、`zerog switch <アカウント> --yes` でアカウントを切り替えられます。読み取り専用の MCP サーバー `zerog-mcp` は同じデータをほかのコーディングエージェントに提供し、何も変更できません。ランチャーは `~/.zerog/bin` にあり（Antigravity が起動したインストール済みの ZeroG が書き込みます）、設定 → エージェント → コマンドラインと MCP にそのパスとコピー用の MCP 設定が表示されます。ZeroG が Antigravity やほかのプログラムの MCP 設定を編集することはありません。

## ZeroG を選ぶ理由

- **Antigravity 専用**：ほかのエージェントやモデルプラットフォームには対応しません。すべての数値は Antigravity 自身の API とローカルファイルから取得します。
- **信頼できるデータ**：各数値には出所を明記します — **公式**（言語サーバーが返した値）、**ログ**（ローカルのログから解析）、**推定**（根拠と範囲つき）。トークン、クォータ、コスト、進捗をでっち上げることはありません。
- **ローカルファースト、テレメトリなし**：チャット履歴、ソースコード、アカウントデータがお使いのコンピューターの外に出ることはありません。
- **ホストを壊さない**：ウィンドウ内コンポーネントはエラー時に自動でオフになります。Antigravity のインストールフォルダー、`config.json`、会話を変更することはなく、サインイン情報が変わるのはアカウントを切り替えたとき（手動、またはオンにした自動切り替え）だけです。
- **安全な自動アップデート**：公式 GitHub Releases のみを使用し、SHA-256 と Ed25519 署名を検証（有効な署名のないリリースはインストールしない）、実行中のバージョンの隣にインストール、失敗時は自動でロールバック。Antigravity や実行中のエージェントを終了させることはありません。
- **軽量**：バックグラウンドサービスはアイドル時に 1 コアの約 0.1 %、メモリは 60–90 MB 程度。ウィンドウ内コンポーネントの描画は約 1.6 ms です（[計測結果](docs/performance.md)）。
- **18 言語**：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Italiano、Tiếng Việt、Türkçe、Polski、Čeština、العربية（右から左のレイアウト）、Bahasa Indonesia、ไทย。パネルと、Antigravity のウィンドウ内の ZeroG のコンポーネントの両方に対応し、既定ではシステムの言語に従います。Antigravity 自身の UI（拡張モード）には 12 言語への翻訳が組み込まれています：简体中文、繁體中文、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Tiếng Việt、Türkçe、ไทย。Antigravity の各バージョンで追加された新しい UI 文言は、12 言語すべてに追加されます。

## インストールとアンインストール

以下の 2 つの方法のほかに、パッケージも使えます：Windows の `…-windows-setup.exe`、macOS の `.dmg`、Debian / Ubuntu の `.deb`（`sudo apt install` のあと、各ユーザーが `zerog-agy-install` を実行）、Homebrew cask、zip 内のダブルクリック用 `Install ZeroG.cmd` / `Install ZeroG.command`。どれも同じインストーラーを実行します。使い方と初回起動時にシステムが確認する内容：[docs/INSTALL.md](docs/INSTALL.md#packages)。

### 動作要件

> - **Antigravity** 2.38 以降で、少なくとも 1 回起動済みであること（2.38.0 で検証済み）。
> - **Windows** 10 / 11（x64）、**macOS** 11+（Apple Silicon、Intel）、**Linux**：Ubuntu 22.04 / 24.04 LTS を CI でテスト、その他のディストリビューションは実験的。**WSL2**：実験的。ZeroG は Antigravity が動作している側にインストールします。
> - **Node.js**：リリースパッケージでは不要です。Node.js 22.13+ がない場合、インストーラーは Antigravity に同梱されているランタイムを使います（読み取りのみで、変更はしません）。ソースからのビルドには Node.js 22.13+ と pnpm が必要です。
> - `npm install` は**不要**（リリースパッケージ）、管理者 / root 権限も**不要**です。
> - **ネットワーク**：ダウンロード時のみ必要です。ZeroG 自体はオフラインで動作し、アップデートの確認時に `api.github.com` へ接続します（オフにできます）。
> - Linux では、展開に `unzip`（または任意のアーカイブツール）が必要です。
>
> 各システムのテスト状況：[互換性](#互換性)。

### 方法 1：エージェントにインストールしてもらう（推奨）

Antigravity のエージェント（または普段使っているローカルのコーディングエージェント）に、次の文を送ってください：

```text
このコンピューターに ZeroG-AGY-Toolkit（Google Antigravity のプラグイン）をインストール（または更新）してください。
https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md に厳密に従ってください：
1. まず ZeroG の README とこのガイドを読むこと。
2. OS、WSL 上かどうか、Antigravity のプロファイルフォルダーが存在するかを確認すること。
3. 依存関係を確認すること（Node.js は任意、Linux では unzip が必要）。自分では何もインストールしないこと。
4. 最新の安定版は github.com/swttttt/ZeroG-AGY-Toolkit/releases からのみ取得すること。
5. zip の SHA-256 を SHA256SUMS.txt と照合し、一致しなければ中止して私に知らせること。
6. まずパッケージ同梱のインストーラーを --doctor（Windows では -Doctor）で実行し、その後でインストールすること。
7. 私の ZeroG の設定、アカウントの記録、会話履歴、ほかのプラグインはそのまま残すこと。
8. Antigravity のプログラムファイルや設定は変更しないこと。Antigravity や実行中のエージェントを終了・再起動しないこと。
9. ダウンロードしたものを決してシェルにパイプしないこと。管理者権限は決して使わないこと。
10. 完了後にもう一度 doctor を実行し、バージョンとプラグインが読み込まれていることを確認すること。
11. インストールしたバージョン、置き換えたバージョン、バックアップの場所、私がまだ行う必要のあること（Customizations でプラグインを有効にする、ZeroG の sidecar を再起動する など）を報告すること。
```

エージェント向けの完全なルールと各ステップのコマンド：[docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)。

### 方法 2：コマンドライン

**Windows（PowerShell）** — 最新の安定版をダウンロードし、SHA-256 を検証してから、展開してインストールします：

```powershell
$ProgressPreference = 'SilentlyContinue'
$repo = 'swttttt/ZeroG-AGY-Toolkit'
$rel  = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
$zip  = $rel.assets | Where-Object { $_.name -like 'ZeroG-AGY-Toolkit-v*-universal.zip' }
$sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' }
$dir  = Join-Path $env:TEMP "zerog-$($rel.tag_name)"
New-Item -ItemType Directory -Force $dir | Out-Null
Invoke-WebRequest $zip.browser_download_url -OutFile "$dir\$($zip.name)"
Invoke-WebRequest $sums.browser_download_url -OutFile "$dir\SHA256SUMS.txt"
$want = ((Get-Content "$dir\SHA256SUMS.txt") -match [regex]::Escape($zip.name) -split '\s+')[0]
$have = (Get-FileHash "$dir\$($zip.name)" -Algorithm SHA256).Hash.ToLower()
if ($want -ne $have) { throw "SHA-256 mismatch for $($zip.name): do not install it" }
Expand-Archive "$dir\$($zip.name)" -DestinationPath $dir -Force
powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\ZeroG-AGY-Toolkit-$($rel.tag_name)\install.ps1"
```

`-ExecutionPolicy Bypass` はその PowerShell プロセスだけに適用され、システムの設定は変わりません。

**macOS**：

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | shasum -a 256 -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

**Linux**：

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | sha256sum -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

**WSL2** — ZeroG は Antigravity が動作している側にインストールする必要があります。まず確認してから選んでください：

```sh
./install.sh --doctor                 # 展開したフォルダー内で：WSL と両側の Antigravity を確認
./install.sh --target windows         # Antigravity が Windows で動作している場合（プロジェクトが WSL 内にある場合も）
./install.sh --target linux           # Antigravity がこの WSL ディストリビューション内で動作している場合（WSLg）
```

`--target` を指定しないと、Antigravity が Windows 側にしかない場合、インストーラーは Linux のファイルシステムにはインストールせず、理由を説明して停止します。両側にある場合は、どちらにするか選ぶよう求めます。

**初回インストール後、Antigravity で有効にする**（ZeroG が Antigravity の設定を勝手に変えることはありません）：Antigravity → **Customizations**（または `customization://zerog` を開く）→ **ZeroG-AGY-Toolkit** プラグインとその sidecar をオンにする → 補助ペインから ZeroG を開く。

**既存のバージョンへの上書きインストール**はアップデートとして扱われます。ZeroG の設定と記録は保持され（`~/.gemini/antigravity/sidecar_data/zerog`）、Antigravity の会話やほかのプラグインには触れず、置き換えられたバージョンは `~/.zerog/backups` にバックアップされます。Antigravity の実行中は、新しいバージョンが古いバージョンの隣にインストールされ、ZeroG 自身のサービスだけが再起動します。Antigravity の再起動は不要です。インストールの確認は `-Doctor` / `--doctor`、最新のバックアップへの復元は `-Restore` / `--restore` で行います。詳細：[docs/INSTALL.md](docs/INSTALL.md)。

### アップデートとアンインストール

**アップデート**（0.4.0 以降）：ZeroG は起動の約 90 秒後と、その後 1 時間ごとに公式 GitHub Releases を確認します。新しいバージョンがあると、パネルの右下に「新しいバージョンがあります」と表示され、**今すぐ更新**、**後で通知**、**変更履歴を見る** を選べます。サイドバー → アップデートセンター、または 設定 → アップデート から手動で確認することもできます。Antigravity のウィンドウでは、新しいバージョンがタイトルバーにボタンとしても表示され、カードが一度だけ自動で開きます。**今すぐ更新** でインストールから ZeroG サービスの再起動まで一度に行い、**後で** で 1 日非表示にします。アップデートは、ダウンロード → SHA-256 と Ed25519 署名の検証 → バックアップ → 実行中のバージョンの隣にインストール → ZeroG サービスのみ再起動、の順に進みます。新しいバージョンが読み込めない、起動時にクラッシュする、または自己チェックに失敗した場合は、以前のバージョンに自動で戻ります。新しいバージョンが起動すると古いバージョンは削除され、完全なバックアップが 1 つだけ `~/.zerog/backups` に残ります。手動で戻すには、そのバックアップを再インストールします：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x には組み込みのアップデーターがありません。上記の方法で 0.4.0 を一度インストールしてください。アップデートの仕組み、すべての設定項目、失敗時の動作：[docs/UPDATE.md](docs/UPDATE.md)。

**アンインストール**（展開したリリースフォルダー内で実行）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows：ZeroG の設定と記録を残す
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows：それらも削除する
```

```sh
./uninstall.sh                     # macOS / Linux：ZeroG の設定と記録を残す
./uninstall.sh --remove-data       # macOS / Linux：それらも削除する
./uninstall.sh --target windows    # WSL2：Windows 側にインストールしたものを削除する
```

アンインストールすると、プラグインフォルダーを `~/.zerog/backups` に移動し（`--restore` で元に戻せます）、ZeroG が変更した Antigravity のショートカットを元に戻し（Windows）、ZeroG が作成したランチャーを削除し（macOS）、ワンクリック切り替え用に保存したサインイン情報（Windows 資格情報マネージャーの `zerog-agy:*`、macOS のキーチェーンと Linux のキーリングにあるサービス `zerog-agy` の項目、キーリングがない場合の `~/.zerog/vault`）を削除し、トレイアイコンを閉じて `~/.zerog/bin` のコマンドライン用ランチャーを削除します。Antigravity の会話、`config.json`、Antigravity 自身のサインイン情報、ほかのプラグインには**一切触れません**。詳細：[docs/UNINSTALL.md](docs/UNINSTALL.md)。

## 互換性

| システム | 状態 | 備考 |
|---|---|---|
| Windows 11 x64 | **検証済み** | メンテナーが Antigravity 2.38.0 と日常的に使用。CI でテスト |
| Windows 10 x64 | **CI** | Windows Server 2022 ランナー |
| macOS 11+ Apple Silicon | **CI** | インストーラー、アップデーター、サービスを CI でテスト。Mac 上で Antigravity と組み合わせての実行はまだ |
| macOS 11+ Intel | 実験的 | CI に Intel ランナーなし |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Linux 版 Antigravity と組み合わせての実行はまだ |
| その他の Linux、ARM | 実験的 | |
| WSL2 | 実験的 | 利用シナリオの判別と `--target` は実装済み。WSL2 マシンでのテストはまだ |

**検証済み** = メンテナーが実際の Antigravity と組み合わせて使用。**CI** = インストーラー、アプリ内アップデート（エンドツーエンド）、ZeroG サービスを、変更のたびに GitHub Actions のそのシステム上でテスト。**実験的** = 実装済みだが未テスト。ワンクリックでのアカウント切り替えは Windows で検証済み、macOS と Linux では実験的です（代替環境でのみテストしており、実際の Antigravity ではまだ試していません）。拡張モードは macOS では実装済みですが未テストで、Linux では Antigravity をフラグ付きで手動起動する必要があります。機能ごと・システムごとの完全な対応表：[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 設定

すべての設定は ZeroG の **設定** ページにあります。セクションをまたいで検索でき、インポート時には変更される項目が一覧表示され、上書きの前にはコピーが保存されます（直近 10 件）。

| 設定 | 既定値 | |
|---|---|---|
| 外観 | システム | テーマ、アニメーション、表示密度、表示言語（既定ではシステムの表示言語に従い、ZeroG が対応していない場合は英語） |
| Antigravity の UI の翻訳 | オン | ZeroG の表示言語へ翻訳（12 言語を内蔵）。ウィンドウ内コンポーネントと同様に、デバッグポート付きで Antigravity を起動する必要あり。Windows ではインストール後に 1 回再起動 |
| ネイティブ UI（拡張モード） | オフ | Antigravity を `--remote-debugging-port=0` 付きで起動する必要あり：ワンクリック再起動、ショートカットへのパラメーター追加（Windows）、「Antigravity (ZeroG)」ランチャー（macOS）、または手動で起動。ウィンドウ内コンポーネントごとにスイッチ 1 つ |
| エージェントのルール | オフ | 進捗の報告、効率的な検索と読み込み |
| コスト見積もり | 組み込みの公式価格 | 価格の基準、独自の価格表、16 通貨とレート（手入力、または必要に応じて ECB の参照レートを取得） |
| プライバシーとデータ | ローカル | ローカル検索インデックス、複数デバイスの集計（オフ）、システム通知 |
| アップデート | 自動、安定版、1 時間 | チャンネル（安定版 / ベータ版）、間隔、ダウンロード前に確認する、ダウンロード後に自動でインストール（オフ）、失敗時に自動でロールバック（オン）、更新履歴 |
| 診断 | — | 接続チェック、互換性、パフォーマンス、診断情報の書き出し（会話、プロンプト、メールアドレス、認証情報は含まない） |

保存場所：プラグインは `~/.gemini/config/plugins/zerog`、ZeroG の設定と記録は `~/.gemini/antigravity/sidecar_data/zerog`、バックアップ・アップデートのダウンロード・拡張モードの状態は `~/.zerog` にあります。

## アーキテクチャ

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["言語サーバー<br>(Connect RPC)"]
    WIN["Antigravity ウィンドウ"]
    SC["Sidecar ホスト"]
  end
  subgraph Z["ZeroG プラグイン (zerog)"]
    BOOT["ブートローダー<br>sidecars/hub/main.mjs"]
    APP["アクティブなバージョン<br>app/{version}/server.mjs"]
    UI["ZeroG パネル<br>React 19"]
    NAT["ウィンドウ内コンポーネント<br>(拡張モード)"]
    UPD["アップデーター"]
  end
  GH["GitHub Releases"]
  SC -->|起動| BOOT -->|active.json| APP
  APP -->|読み取り専用のクエリ| LS
  APP --> UI
  APP -->|CDP、ループバック| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|新しいバージョンスロット + sidecar の再起動| SC
```

- **サービス**：Node.js 22.13+ 上の TypeScript（Antigravity 同梱のランタイムで起動）。`127.0.0.1` のみで待ち受け、すべてのリクエストにホストのトークンが必要です。ホストのデータは寛容な zod スキーマで検証し、API の変更は診断ページで警告します。
- **インターフェース**：React 19、Vite、プレーンな SVG チャート、デザイントークン、18 言語（型チェックによって全言語のキーを同一に保っています）。
- **拡張モード**：Antigravity 自身のデバッグポートを通じて、isolated world にコンポーネントを配置します。Antigravity の UI 用のセレクターは `src/shared/host-anchors.ts` にまとめています。
- **バージョンスロット**：各バージョンは `sidecars/hub/app/<version>/` に置かれ、ブートローダーは `active.json` に記載されたバージョンを起動します。新しいバージョンは自己確認が済むまで試用期間となり、確認できなければ以前のバージョンに戻ります。
- **プラットフォームアダプター**（`src/platform/`）：システムの判別、パス、空き容量、ZeroG サービスの再起動を 1 か所に集約しています。

構成：`src/host`（ホストアダプター）· `src/core`（使用状況、コンテキスト、クォータ、プロジェクト）· `src/agents`（タスクセンター）· `src/native`（拡張モード）· `src/update`（アップデーター）· `src/platform`（プラットフォームアダプター）· `src/installer`（インストーラー）· `src/server`（HTTP サービスとストレージ）· `ui/src`（インターフェース）· `tests`（vitest）。

## プライバシーとセキュリティ

- お使いのコンピューター上でのみ動作し、**テレメトリはありません**。チャット履歴、ソースコード、アカウントデータはアップロードされません。
- ZeroG 自身のネットワークアクセスは 2 種類だけです：アップデートの確認（GitHub の公開リリース一覧とリリースファイル。オフにできます）と、為替レートを求めたときの `api.frankfurter.dev`（送るのは通貨コードのみ）。ほかに、あなたがオンにしたときだけ別のプログラムが行う通信が 2 つあります：バックグラウンド読み取りをオンにすると、Antigravity 公式 CLI `agy` が Antigravity 自身のクライアントとして Google からほかのアカウントのクォータを読み取ります。SSH ホストへサインインを同期するときは、あなた自身の `ssh` が指定したホストに接続します。
- アップデートはこのリポジトリの GitHub Releases からのみ取得します：SHA-256 と Ed25519 署名を検証（有効な署名のないリリースはインストールしません）、ダウングレードは拒否、厳格に展開（パストラバーサル、リンク、圧縮爆弾を防止）、専用のバージョンフォルダーにインストール、パッケージ内のスクリプトは一切実行せず、失敗時は自動でロールバックします。
- ZeroG 自身のサービスは `127.0.0.1` のみで待ち受け、プラグインモードではすべてのリクエストにホストのトークンまたはローカルトークン（後述）を要求します。ログはマスクされ（トークン、キー、メールアドレス）、ファイルはモード 0600 でアトミックに書き込まれます。
- 既定では Antigravity に対して読み取り専用です。書き込むのは、あなたが確認した操作（エージェントの停止、スター / アーカイブ / 分岐、プロンプトの挿入、拡張モード、アカウントの切り替え、エージェントのルール）と、あなたがオンにした自動切り替えのときだけです。ZeroG があなたの代わりに何かを承認することはありません。
- ワンクリック切り替え用に保存したサインイン情報は、システムの資格情報ストア（Windows 資格情報マネージャー、macOS のログインキーチェーン、Linux の Secret Service）にだけ置かれます。キーリングのない Linux では、あなただけが読めるファイル（`~/.zerog/vault`）になります。バックグラウンド読み取りでは、`agy` がそのアカウントのサインイン情報だけを置いた一時フォルダーで動作し、終わるとフォルダーは削除されます。ZeroG は OAuth のシークレットを持たず、自分から Google に接続することもありません。
- コマンドライン、MCP サーバー、トレイアイコンは、`~/.zerog/endpoint.json` のローカルトークンで `127.0.0.1` の ZeroG に接続します。このファイルはあなただけが読め、起動のたびに新しくなり、終了時に削除されます。このファイルを読めるローカルのプログラムは、アカウントの切り替えを含む ZeroG のすべての API を呼び出せます。読み取り専用なのは MCP サーバーだけです。
- SSH ホストへのサインイン同期では、あなた自身の `ssh` を鍵または ssh-agent だけで使います（パスワードは尋ねず、未知のホスト鍵は拒否します）。サインイン情報は ssh の標準入力だけを通り、こちら側でも相手側でもコマンドラインには現れません。どの操作にも確認が必要で、ローカルのログ `~/.zerog/ssh-sync.json` にサインイン情報は含まれません。
- 拡張モードのデバッグポートはローカルでのみ待ち受け、Web ページからは接続できませんが、コンピューター上のほかのプログラムからは接続できます。お使いのコンピューターのソフトウェアを信頼できる場合にのみオンにしてください。

完全な監査：[docs/security.md](docs/security.md)。脆弱性の報告：[SECURITY.md](SECURITY.md)。

## FAQ

**ZeroG は Google の公式製品ですか？**
いいえ。ZeroG は独立したオープンソースプロジェクトで、Google との提携関係も、Google による推奨もありません。

**データをアップロードしますか？**
いいえ。テレメトリもサーバーもありません。ZeroG 自身のネットワークリクエストは、アップデートの確認（オフにできます）と、あなたが求めたときの為替レートの取得だけです。バックグラウンド読み取りをオンにすると `agy` が Antigravity 自身のクライアントとして Google に接続し、サインインの同期では指定した SSH ホストにだけ接続します。

**Antigravity を変更しますか？**
Antigravity のインストールフォルダー、`config.json`、会話を変更することはありません。サインイン情報が変わるのは、アカウントを切り替えたとき（または自動切り替えをオンにしたとき）だけです。ウィンドウ内コンポーネントは拡張モードのときだけページに追加され、オフにすると消えます。

**アップデートで Antigravity は再起動しますか？**
いいえ。ZeroG は Antigravity に、ZeroG 自身の sidecar の再起動だけを依頼します。Antigravity のウィンドウや実行中のエージェントには影響しません。

**0.3.x からアップグレードするには？**
0.3.x には組み込みのアップデーターがありません。[コマンドライン](#方法-2コマンドライン)で 0.4.0 を一度インストールしてください。それ以降のバージョンはアプリ内で案内されます。

**macOS や Linux で動きますか？**
インストールと実行はでき、インストーラーとアップデーターは CI でテストされていますが、これらのシステムで実際の Antigravity と組み合わせての使用はまだ行われていません。ワンクリックでのアカウント切り替えはこれらのシステムでは実験的です。[互換性](docs/COMPATIBILITY.md)を参照してください。報告を歓迎します。

**コストに「推定」と表示されるのはなぜですか？**
Antigravity はコストを報告しません。ZeroG はプロバイダーが公開している価格と実際のトークン数から計算し、価格の出所と基準を明記します。

**問題が起きたときは？**
まず [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) を確認し、それから該当するテンプレートで [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) を作成して、設定 → 診断 → 診断情報を書き出す で保存したファイルを添付してください。

## ロードマップ

次の予定：macOS と Linux で Antigravity と組み合わせて実行し（ワンクリックでのアカウント切り替えを含む）「検証済み」にすること、新しい Antigravity バージョンへの追従。検討中：ネットワークセンター、自動化ルール、外観プリセットの追加。すべての項目：[ROADMAP.md](ROADMAP.md)。

## コントリビュート

コントリビューションを歓迎します！まず [CONTRIBUTING.md](CONTRIBUTING.md) と [行動規範](CODE_OF_CONDUCT.md) をお読みください。

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + インターフェース 127.0.0.1:47811（お使いの Antigravity に読み取り専用で接続）
pnpm check    # lint + 型チェック + テスト + ビルド + スモークテスト
pnpm e2e      # エンドツーエンドのアップデートテスト
```

## ライセンス

[MIT](LICENSE) © ZeroG-AGY-Toolkit contributors

## 謝辞

- [Google Antigravity](https://antigravity.google/) — ZeroG が拡張する対象です。Google および Antigravity は Google LLC の商標です。ZeroG は Google と提携関係にありません。
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — この README とインストールのセクションの構成は、これを参考にしています（そのコード、コマンド、素材は一切使用していません）。
- オープンソースの依存関係：[React](https://react.dev/)、[Vite](https://vite.dev/)、[esbuild](https://esbuild.github.io/)、[zod](https://zod.dev/)、[Lucide](https://lucide.dev/)、[Vitest](https://vitest.dev/)、[TypeScript](https://www.typescriptlang.org/)、[pnpm](https://pnpm.io/)。
- バッジは [Shields.io](https://shields.io/) によるものです。行動規範は [Contributor Covenant](https://www.contributor-covenant.org/) を参考にしています。
