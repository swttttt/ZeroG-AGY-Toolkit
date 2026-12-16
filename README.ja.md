[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | **日本語** | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
<b>Google Antigravity</b> のために作られた、ローカルファーストな拡張ツールキット。<br>
クォータとコストの分析 · 無重力エフェクトとウィンドウの拡張 · ワンクリックのアカウント切り替え · TUN 不要の独立プロキシ · Antigravity の UI を 12 言語に翻訳 · オプションの AI 補助
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#zerog-を選ぶ理由"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 の表示言語"></a>
</p>

<p align="center">
  <a href="#ハイライト">ハイライト</a> ·
  <a href="#スクリーンショット">スクリーンショット</a> ·
  <a href="#無重力エフェクト">無重力エフェクト</a> ·
  <a href="#インストールとアンインストール">インストール</a> ·
  <a href="#プライバシーとセキュリティ">プライバシーとセキュリティ</a> ·
  <a href="docs/COMPATIBILITY.md">互換性</a> ·
  <a href="CHANGELOG.md">変更履歴</a>
</p>

---

## ハイライト

- **クォータとコストをエンドツーエンドで**：クォータ、トークン、キャッシュ、コンテキスト、最初のトークンまでのレイテンシ、コスト見積もりをひとつのパネルに集約し、すべての数値に出所（公式 / ログ / 推定）を表示します。サブエージェント、`agy` CLI、安全プリチェックの呼び出しも集計に含まれます。
- **Antigravity に溶け込む**：Antigravity の左サイドバーから ZeroG を開けます。拡張モードでは、残量ハロー、概要パネル、各返信の下の数値が Antigravity のウィンドウ内に直接表示され、Antigravity 自身の UI を 12 言語に翻訳できます。
- **無重力エフェクト**：彗星の光、琥珀色の承認待ち、フェーズオーブ。一目見るだけで、エージェントがいま何をしていて、あなたを待っているかどうかが分かります。
- **アカウントとマルチインスタンス**：ワンクリックでのアカウント切り替え、ほかのアカウントのクォータのバックグラウンド読み取り、クォータが少なくなったときの提案または自動切り替え。複数の Antigravity インスタンス。SSH ホストと WSL2 へのサインイン同期。
- **TUN 不要の独立プロキシ**：Antigravity 全体を HTTP / HTTPS / SOCKS5 プロキシ経由にし、認証情報はコマンドラインではなくローカルのリレーを通します。ポートの検出、接続テスト、HTTP/1.1 の強制。
- **オプションの AI 補助（既定ではオフ）**：自分のモデルプロバイダーを使って、思考過程とサイドバーのタイトルの翻訳、`Tab` での補完、プロンプトの強化を行ったり、手元の Codex CLI / Claude Code CLI にタスクを任せたりできます。キーはこのコンピューターから出ません。

## スクリーンショット

すべてのスクリーンショットは、実際の Antigravity データで動作している本物の ZeroG です。アカウント、プロジェクト、会話のタイトル、パス、コミットメッセージはぼかしてあります。

![コントロールセンター](screenshots/en/dashboard.png)

| | |
|---|---|
| ![使用状況](screenshots/en/usage.png)<br>**使用状況**：トークン、キャッシュ、レイテンシ、コスト見積もり | ![クォータ](screenshots/en/quota.png)<br>**クォータ**：残量、消費ペース、枯渇予測 |
| ![アカウント](screenshots/en/accounts.png)<br>**アカウント**：プラン、ヘルスチェック、ワンクリック切り替え | ![ネイティブ UI](screenshots/en/native-ui.png)<br>**ネイティブ UI**：Antigravity のウィンドウ内のコンポーネント |

<details>
<summary>残り 6 ページを表示</summary>

| | |
|---|---|
| ![コンテキスト](screenshots/en/context.png)<br>**コンテキスト**：ウィンドウの構成、増加、状態 | ![セッション](screenshots/en/sessions.png)<br>**セッション**：検索、整理、分岐、書き出し |
| ![タスクセンター](screenshots/en/tasks.png)<br>**タスクセンター**：ネイティブエージェント、計画、ツール呼び出し | ![プロジェクト](screenshots/en/projects.png)<br>**プロジェクト**：会話、トークン、Git コミットのタイムライン |
| ![プロンプト](screenshots/en/prompts.png)<br>**プロンプト**：シナリオ別テンプレートとプロンプト履歴 | ![外観](screenshots/en/appearance.png)<br>**外観**：テーマ、アニメーション、密度、言語 |

</details>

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

### ZeroG パネル（Antigravity の左サイドバーまたは補助ペイン）

ZeroG は Antigravity の左サイドバーに専用の入口を持っています（プラグイン自身の MCP App、`zerog_panel`）。クリックすると Antigravity の中に 1 ページ全体で開きます。補助ペインもこれまでどおり使えます。

| ページ | 表示内容 |
|---|---|
| コントロールセンター | 接続状態、アカウントとプラン、現在のモデル、実行中のセッション、クォータ残量とリセットまでのカウントダウン、今日および 7/30 日間のトークン、キャッシュヒット率、最初のトークンまでのレイテンシと出力速度、使用量の推移、アクティビティのヒートマップ、モデルの内訳。カードは並べ替え・非表示が可能 |
| 使用状況 | 入力 / 出力 / 推論 / キャッシュのトークンを 1 時間単位から 1 年単位まで。モデル、セッション、プロジェクト、アカウントでクロスフィルター。呼び出しごとのリクエスト一覧（再試行、キャッシュ切れ、コンテキスト圧縮に印付き）。サブエージェント（Antigravity がアンロードした後も集計）、`agy` CLI、安全プリチェックの呼び出し。組み込みの公式価格による 16 通貨でのコスト見積もり。CSV / JSON 書き出し。オプションで複数デバイスと SSH ホストの集計 |
| コンテキスト | ウィンドウの使用量、Antigravity 独自のカテゴリ別の構成、増加曲線、最も大きいメッセージ、状態、残りターン数（根拠つき） |
| クォータ | すべてのクォータグループの各ウィンドウとリセットまでの時間、履歴、直近のペースに基づく枯渇予測、残量低下アラート |
| セッション | Antigravity 公式の検索とローカルの全文インデックス、フィルター、スター / ピン留め / アーカイブ、タグとグループ、任意のターンからの分岐、Markdown / JSON 書き出し、一括操作 |
| タスクセンター | 実行中・承認待ち・アイドル状態のネイティブエージェントとサブエージェント。並列タイムライン。エージェントが書いた計画。ツール呼び出しのタイムラインと失敗理由。MCP とバックグラウンドタスク。確認後に公式 API で停止 |
| アカウント | 現在のアカウント、過去に確認したアカウントと最後のクォータ読み取り値、メモとグループ、ヘルスチェック、**ワンクリックでのアカウント切り替え**（Windows。macOS と Linux では実験的）、Antigravity デスクトップ版のサービス（予備は `agy`） による、サインインしていないアカウントのクォータのバックグラウンド読み取り（既定ではオフ）、現在のアカウントのクォータが少なくなったときの提案または残りが最も多い保存済みアカウントへの自動切り替え、アカウントごとのプロキシ、SSH ホストへのサインイン同期 |
| マルチインスタンス | 複数の Antigravity ウィンドウを並べて実行。それぞれに専用のデータフォルダー（`--user-data-dir`）、名前、起動時に開くフォルダー、プロキシ、追加の引数を設定できます。Google のサインインはすべてのインスタンスで共通なので、分けられるのはプロジェクトと設定で、アカウントではありません |
| プロジェクト | ワークスペースごとの会話、トークン、推定コスト、Git コミットと行数、アクティビティのタイムライン |
| プロンプト | 組み込みのシナリオ別テンプレート 10 種、自作テンプレート、`{{variables}}`、プロジェクト専用テンプレート、プロンプト履歴。入力欄に挿入するだけで、代わりに送信することはありません |
| アップデートセンター | GitHub Releases で新しいバージョンを確認、ワンクリック更新、進行状況、更新履歴。新しいバージョンが起動に失敗すると自動でロールバック、手動で戻すには `--restore` |
| 設定 | 18 の表示言語、テーマ、アニメーション、密度、トレイ / メニューバーアイコン、ネイティブ UI、ネットワークとプロキシ、AI 補助・外部モデル、エージェントのルール、コマンドラインと MCP、価格と通貨、プライバシーとデバイス（SSH ホスト、WSL2）、アップデート、診断（互換性チェックを含む）、設定のインポート / エクスポートとコピー |

`Ctrl/⌘ + K` で、どこからでもコマンドパレットを開けます。

### Antigravity のウィンドウ内（拡張モード）

各項目には個別のスイッチがあり、エラーが起きると自動でオフになり、オフにすると消えます。

- **入力欄とクォータ**：クォータの電池アイコンとクォータカード、**残量ハロー**、7 日間で均等に使う場合のペースの目安と Gemini の 2 つのクォータ期間、モデルメニューのクォータ。コンテキストの警告と任意のコンテキスト目標（256K / 500K / 1M）、ストリーミングが止まったときの警告。
- **概要と会話**：概要パネル（現在のタスク、計画とステップごとの軌跡、コンテキスト、サブエージェントの使用量。狭いウィンドウでも固定表示できます）。会話の統計（Git ブランチと変更、ターン数 / トークン / コスト / 速度のグラフ）。各返信の下にモデル、トークン、キャッシュヒット、推定コスト、呼び出しごとのキャッシュの内訳。思考ブロックの自動展開と、完了した MCP カードの自動折りたたみ。
- **サイドバー**：実行状態とアニメーション（タイマー、計画の進捗、承認待ち）、タイトルの前の作成日、実行中タスクの固定グループ、プロジェクトごとの表示件数、ウィンドウタイトルの未読数。フォルダーをサイドバーにドロップするとプロジェクトを開始できます。
- **編集とファイル**：メッセージをその場で編集（そのステップから分岐）。ドロップまたは貼り付けた大きなファイルはネイティブのファイル参照に、長い貼り付けはファイルになります。ファイルのピルと `file://` リンクにホバーツールバー（プレビュー、既定のアプリで開く、ファイルマネージャーで表示、パスをコピー、入力欄に挿入）。`.xlsx` / `.csv` / `.tsv` / `.docx` のオフラインプレビューと、サンドボックス内でのローカル `.html` の表示。ファイルの右クリックメニュー。
- **検索と Git**：Antigravity 自身の検索ボックスにローカルの全文検索の結果を表示。Git ブランチの検索と切り替え。
- **見た目と操作**：テーマプリセット（`native` / `oled` / `grayscale` / `nord` / `warm`）と独自のアクセントカラー、角丸、CSS。ローカルフォントの選択。ウィンドウ内コマンドパレット（`Ctrl/⌘ + Shift + K`）、タイトルバーのクイック操作と今日の使用量、カスタムショートカット。会話の書き出し（Markdown / JSON。必要ならツール呼び出しと思考過程も含められます）。
- **Antigravity の UI を 12 言語で**：メニュー、設定、ダイアログ、承認、クォータとプランのページを翻訳し、時刻と日付はローカルの形式で表示、カスタム辞書も使えます。会話、コード、ファイル名、あなたが付けたタイトルはそのままです。

### ネットワークとプロキシ（TUN 不要）

設定 → ネットワークとプロキシ：システム全体の TUN をオンにせずに、Antigravity 全体を HTTP、HTTPS、SOCKS5、SOCKS5h のいずれかのプロキシ経由で通信させます。ユーザー名とパスワード付きのプロキシは ZeroG が `127.0.0.1` で動かすリレーを経由するため、認証情報が起動フラグ、ショートカット、ログ、書き出し、同期に現れることはありません。よく使われるローカルのプロキシポートを検出し、接続をその場でテストし、HTTP/1.1 を強制して（`--disable-http2` + `GODEBUG=http2client=0`）一部のプロキシで起きる HTTP/2 の停止を避けられます。そのうえで、ワンクリックで Antigravity をプロキシ経由で再起動するか、デスクトップのランチャーに書き込みます。アカウントごと、インスタンスごとに個別のプロキシも設定できます。

### AI 補助と外部サブエージェント（既定ではオフ）

設定 → AI 補助・外部モデル：自分のモデルプロバイダー（OpenAI Chat、OpenAI Responses、Anthropic、Gemini、または互換ゲートウェイの URL）を接続し、使いたいものをオンにします：思考過程の翻訳、外国語のサイドバータイトルの翻訳（オフにすると元に戻ります）、入力欄での `Tab` 補完、プロンプト強化ボタン。または、手元にインストールした Codex CLI、Claude Code CLI、カスタムモデルに独立したタスクを任せることもできます。API キーはこのコンピューターから出ず、画面上ではマスクされ、ログ、書き出し、デバイス間の同期には含まれません。設定するまで何も送信されません。ZeroG の分析と拡張がこれらの機能に依存することはありません。

### エージェントのルール（既定ではオフ）

Antigravity のエージェントに 2 つの作業習慣を加えます：「進捗の報告」と「効率的な検索と読み込み」。Antigravity のドキュメントに書かれた方法で、ZeroG 自身のプラグインフォルダー内の `rules/` に書き込み、オフにすると削除します。Antigravity のリクエストと承認には手を加えません。

### コマンドラインと MCP

ZeroG の実行中は、ターミナルの `zerog` コマンドで状態、クォータ、アカウント、使用状況、実行中のタスクを確認でき（`status`、`quota`、`accounts`、`usage`、`tasks`。いずれも `--json` 対応）、`zerog switch <アカウント> --yes` でアカウントを切り替えられます。読み取り専用の MCP サーバー `zerog-mcp` は同じデータをほかのコーディングエージェントに提供し、何も変更できません。ランチャーは `~/.zerog/bin` にあり（Antigravity が起動したインストール済みの ZeroG が書き込みます）、設定 → エージェント → コマンドラインと MCP にそのパスとコピー用の MCP 設定が表示されます。左サイドバーの入口は ZeroG プラグインに同梱された MCP App で、プラグイン自身の `mcp_config.json` で宣言されています。ZeroG が Antigravity やほかのプログラムの MCP 設定を編集することはありません。

### 拡張機能

ほかのプラグインは、[拡張機能の規約](docs/EXTENSIONS.en.md)に従うことで ZeroG と共存できます。自分のノードに `[data-zg-ext-root]` を付ければ、ZeroG はそれを翻訳も再描画もしません。`--zg-*` テーマ変数を使えば ZeroG のテーマプリセットに追従できます。登録一覧は [plugins/registry.json](plugins/registry.json) です。

## ZeroG を選ぶ理由

- **Antigravity のために**：中核の分析と拡張は Antigravity だけを対象とし、すべての数値は Antigravity 自身の API とローカルファイルから取得します。複数の IDE を扱う汎用の管理パネルではありません。オプションの AI 補助と外部サブエージェントは既定ではオフで、設定したときにだけ動作します。
- **信頼できるデータ**：各数値には出所を明記します — **公式**（言語サーバーが返した値）、**ログ**（ローカルのログから解析）、**推定**（根拠と範囲つき）。トークン、クォータ、コスト、進捗をでっち上げることはありません。
- **ローカルファースト、テレメトリなし**：チャット履歴、ソースコード、アカウントデータがお使いのコンピューターの外に出ることはありません。
- **ホストを壊さない**：ウィンドウ内コンポーネントはエラー時に自動でオフになります。Antigravity のインストールフォルダー、`config.json`、会話を変更することはなく、サインイン情報が変わるのはアカウントを切り替えたとき（手動、またはオンにした自動切り替え）だけです。
- **Antigravity の更新に追従**：Antigravity がアップデートされると、ZeroG は読み取り専用の互換性チェックを実行します（設定 → 診断 → 互換性）。まだ検証されていないバージョンではアカウントの切り替えを保留し、対応するウィンドウの部品がなくなったコンポーネントは自動でオフになります。
- **安全な自動アップデート**：公式 GitHub Releases のみを使用し、SHA-256 と Ed25519 署名を検証（有効な署名のないリリースはインストールしない）、実行中のバージョンの隣にインストール、失敗時は自動でロールバック。Antigravity や実行中のエージェントを終了させることはありません。
- **軽量**：バックグラウンドサービスはアイドル時に 1 コアの約 0.1 %、メモリは 60–90 MB 程度。ウィンドウ内コンポーネントの描画は約 1.6 ms です（[計測結果](docs/performance.md)）。
- **18 言語**：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Italiano、Tiếng Việt、Türkçe、Polski、Čeština、العربية（右から左のレイアウト）、Bahasa Indonesia、ไทย。パネルと、Antigravity のウィンドウ内の ZeroG のコンポーネントの両方に対応し、既定ではシステムの言語に従います。Antigravity 自身の UI（拡張モード）には 12 言語への翻訳が組み込まれています：简体中文、繁體中文、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Tiếng Việt、Türkçe、ไทย。Antigravity の各バージョンで追加された新しい UI 文言は、12 言語すべてに追加されます。

## インストールとアンインストール

### 動作要件

> - **Antigravity** 2.38 以降で、少なくとも 1 回起動済みであること（2.38.0 で検証済み）。
> - **Windows** 10 / 11（x64）、**macOS** 11+（Apple Silicon、Intel）、**Linux**：Ubuntu 22.04 / 24.04 LTS を CI でテスト、その他のディストリビューションは実験的。**WSL2**：実験的。ZeroG は Antigravity が動作している側にインストールします。
> - **Node.js**：リリースパッケージでは不要です。Node.js 22.13+ がない場合、インストーラーは Antigravity に同梱されているランタイムを使います（読み取りのみで、変更はしません）。ソースからのビルドには Node.js 22.13+ と pnpm が必要です。
> - `npm install` は**不要**、管理者 / root 権限も**不要**です（`.deb` の `apt install` の手順だけは `sudo` が必要です）。
> - **ネットワーク**：ダウンロード時のみ必要です。ZeroG 自体はオフラインで動作し、アップデートの確認時に `api.github.com` へ接続します（オフにできます）。それ以外の通信はすべて、あなたがオンにしたときだけ行われます。[プライバシーとセキュリティ](#プライバシーとセキュリティ)を参照してください。
>
> 各システムのテスト状況：[互換性](#互換性)。

### 方法 1：パッケージをダウンロード（最も簡単）

[最新のリリース](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest)から、お使いのシステム用のファイルをダウンロードします：

| システム | ファイル | 使い方 |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | ダブルクリック |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | 開いて `Install ZeroG.command` をダブルクリック |
| macOS（Homebrew） | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` のあと、各ユーザーが `zerog-agy-install` を実行 |
| その他の Linux、WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | 展開して `./install.sh` を実行（方法 3 を参照） |

どれも同じインストーラーを実行し、リリースの署名付き `SHA256SUMS.txt` に記載されています。パッケージには Authenticode や Apple の署名がないため、初回起動時に Windows SmartScreen または macOS Gatekeeper が確認を求めます。どこをクリックすればよいか：[docs/INSTALL.md](docs/INSTALL.md#packages)。

### 方法 2：エージェントにインストールしてもらう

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

### 方法 3：コマンドライン

最新の安定版をダウンロードし、SHA-256 を検証してから、展開してインストールします。お使いのシステムを開いてください：

<details>
<summary><b>Windows（PowerShell）</b></summary>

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

</details>

<details>
<summary><b>macOS</b></summary>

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

</details>

<details>
<summary><b>Linux</b></summary>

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

</details>

<details>
<summary><b>WSL2</b></summary>

ZeroG は Antigravity が動作している側にインストールする必要があります。まず確認してから選んでください：

```sh
./install.sh --doctor                 # 展開したフォルダー内で：WSL と両側の Antigravity を確認
./install.sh --target windows         # Antigravity が Windows で動作している場合（プロジェクトが WSL 内にある場合も）
./install.sh --target linux           # Antigravity がこの WSL ディストリビューション内で動作している場合（WSLg）
```

`--target` を指定しないと、Antigravity が Windows 側にしかない場合、インストーラーは Linux のファイルシステムにはインストールせず、理由を説明して停止します。両側にある場合は、どちらにするか選ぶよう求めます。

</details>

**初回インストール後、Antigravity で有効にする**（ZeroG が Antigravity の設定を勝手に変えることはありません）：Antigravity → **Customizations**（または `customization://zerog` を開く）→ **ZeroG-AGY-Toolkit** プラグインとその sidecar をオンにする → 左サイドバーの入口または補助ペインから ZeroG を開く。

**既存のバージョンへの上書きインストール**はアップデートとして扱われます。ZeroG の設定と記録は保持され（`~/.gemini/antigravity/sidecar_data/zerog`）、Antigravity の会話やほかのプラグインには触れず、置き換えられたバージョンは `~/.zerog/backups` にバックアップされます。Antigravity の実行中は、新しいバージョンが古いバージョンの隣にインストールされ、ZeroG 自身のサービスだけが再起動します。Antigravity の再起動は不要です。インストールの確認は `-Doctor` / `--doctor`、最新のバックアップへの復元は `-Restore` / `--restore` で行います。詳細：[docs/INSTALL.md](docs/INSTALL.md)。

### アップデートとアンインストール

**アップデート**（0.4.0 以降）：ZeroG は起動の約 90 秒後と、その後 1 時間ごとに公式 GitHub Releases を確認します。新しいバージョンがあると、パネルの右下に「新しいバージョンがあります」と表示され、**今すぐ更新**、**後で通知**、**変更履歴を見る** を選べます。サイドバー → アップデートセンター、または 設定 → アップデート から手動で確認することもできます。Antigravity のウィンドウでは、新しいバージョンがタイトルバーにボタンとして表示され、アップデートカードが一度だけ自動で開きます：両方のバージョン、リリース日、表示言語で書かれた新機能の概要、パッケージが署名済みかどうかとそのサイズ。**今すぐ更新** を押すと、カードには全体の進行状況と 4 つのステップ（ダウンロード、検証、インストール、再起動）が、タイトルバーのボタンには進行状況のリングが表示されます。**後で** で 1 日非表示にし、**このバージョンをスキップ** でそのバージョンを案内しなくなります。アップデートは、ダウンロード → SHA-256 と Ed25519 署名の検証 → バックアップ → 実行中のバージョンの隣にインストール → ZeroG サービスのみ再起動、の順に進みます。新しいバージョンが読み込めない、起動時にクラッシュする、または自己チェックに失敗した場合は、以前のバージョンに自動で戻ります。以前のバージョンは次のアップデートの自己確認が済むまで残り、設定 → アップデート → **v… にロールバック** で戻せます（データは現在のまま保たれます）。`~/.zerog/backups` の完全なバックアップも引き続き残ります。再インストールするには：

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

アンインストールすると、プラグインフォルダーを `~/.zerog/backups` に移動し（`--restore` で元に戻せます）、ZeroG が変更した Antigravity のショートカットを元に戻し（Windows）、ZeroG が作成したランチャーを削除し（macOS）、ワンクリック切り替え用に保存したサインイン情報（Windows 資格情報マネージャーの `zerog-agy:*`、macOS のキーチェーンと Linux のキーリングにあるサービス `zerog-agy` の項目、キーリングがない場合の `~/.zerog/vault`）を削除し、トレイアイコンを閉じて `~/.zerog/bin` のコマンドライン用ランチャーを削除します。Antigravity の会話、`config.json`、Antigravity 自身のサインイン情報、ほかのプラグインには**一切触れません**。Homebrew の場合は `brew uninstall --cask zerog-agy-toolkit`、`.deb` の場合は各ユーザーがまず `zerog-agy-uninstall` を実行します。詳細：[docs/UNINSTALL.md](docs/UNINSTALL.md)。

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

**検証済み** = メンテナーが実際の Antigravity と組み合わせて使用。**CI** = インストーラー、アプリ内アップデート（エンドツーエンド）、ZeroG サービスを、変更のたびに GitHub Actions のそのシステム上でテスト。**実験的** = 実装済みだが未テスト。ワンクリックでのアカウント切り替えは Windows で検証済み、macOS と Linux では実験的です（代替環境でのみテストしており、実際の Antigravity ではまだ試していません）。拡張モードは、macOS ではワンクリック再起動、「Antigravity (ZeroG)」ランチャー、オプションのコールドスタート時の自動再起動に、Linux ではワンクリック再起動と XDG `.desktop` ランチャーに対応していますが、どちらもまだ実際の Antigravity では試していません。機能ごと・システムごとの完全な対応表：[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 設定

すべての設定は ZeroG の **設定** ページにあります。セクションをまたいで検索でき、インポート時には変更される項目が一覧表示され、上書きの前にはコピーが保存されます（直近 10 件）。

| 設定 | 既定値 | |
|---|---|---|
| 外観 | システム | テーマ、アニメーション、表示密度、表示言語（既定ではシステムの表示言語に従い、ZeroG が対応していない場合は英語） |
| Antigravity の UI の翻訳 | オン | ZeroG の表示言語へ翻訳（12 言語を内蔵）。ウィンドウ内コンポーネントと同様に、デバッグポート付きで Antigravity を起動する必要あり。Windows ではインストール後に 1 回再起動 |
| ネイティブ UI（拡張モード） | オフ | Antigravity を `--remote-debugging-port=0` 付きで起動する必要あり：ワンクリック再起動、ショートカットへのパラメーター追加（Windows）、macOS では「Antigravity (ZeroG)」ランチャーまたはコールドスタート時の自動再起動（オフ）、Linux では `.desktop` ランチャー、または手動で起動。ウィンドウ内コンポーネントごとにスイッチ 1 つ、テーマプリセットとカスタム CSS |
| ネットワークとプロキシ | オフ | 独立プロキシ（http / https / socks5 / socks5h、認証情報付きも可）、ローカルポートの検出、接続テスト、HTTP/1.1 の強制、プロキシ経由での再起動またはランチャーへの書き込み |
| AI 補助・外部モデル | オフ | 独自のモデルプロバイダーとキー（このコンピューターにのみ保存）、思考過程の翻訳、タイトルの翻訳、`Tab` 補完、プロンプト強化、外部サブエージェント |
| エージェントのルール | オフ | 進捗の報告、効率的な検索と読み込み |
| コスト見積もり | 組み込みの公式価格 | 価格の基準、独自の価格表、16 通貨とレート（手入力、または必要に応じて ECB の参照レートを取得） |
| プライバシーとデータ | ローカル | ローカル検索インデックス、複数デバイスの集計と設定の同期（オフ）、`agy` CLI と安全プリチェックの使用量、SSH ホストの使用量（ホスト側に ZeroG は不要）、WSL2 へのサインイン同期 |
| アップデート | 自動、安定版、1 時間 | チャンネル（安定版 / ベータ版）、間隔、ダウンロード前に確認する、ダウンロード後に自動でインストール（オフ）、失敗時に自動でロールバック（オン）、更新履歴 |
| 診断 | — | 接続チェック、互換性チェック、パフォーマンス、診断情報の書き出し（会話、プロンプト、メールアドレス、認証情報は含まない） |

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
    MCPAPP["左サイドバーの入口<br>MCP App"]
    NAT["ウィンドウ内コンポーネント<br>(拡張モード)"]
    UPD["アップデーター"]
  end
  GH["GitHub Releases"]
  SC -->|起動| BOOT -->|active.json| APP
  APP -->|読み取り専用のクエリ| LS
  APP --> UI
  MCPAPP -->|ローカルトークン| APP
  APP -->|CDP、ループバック| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|新しいバージョンスロット + sidecar の再起動| SC
```

- **サービス**：Node.js 22.13+ 上の TypeScript（Antigravity 同梱のランタイムで起動）。`127.0.0.1` のみで待ち受け、すべてのリクエストにホストのトークンが必要です。ホストのデータは寛容な zod スキーマで検証し、API の変更は診断ページで警告します。
- **インターフェース**：React 19、Vite、プレーンな SVG チャート、デザイントークン、18 言語（型チェックによって全言語のキーを同一に保っています）。
- **拡張モード**：Antigravity 自身のデバッグポートを通じて、isolated world にコンポーネントを配置します。Antigravity の UI 用のセレクターは `src/shared/host-anchors.ts` にまとめています。
- **バージョンスロット**：各バージョンは `sidecars/hub/app/<version>/` に置かれ、ブートローダーは `active.json` に記載されたバージョンを起動します。新しいバージョンは自己確認が済むまで試用期間となり、確認できなければ以前のバージョンに戻ります。
- **プラットフォームアダプター**（`src/platform/`）：システムの判別、パス、空き容量、ZeroG サービスの再起動を 1 か所に集約しています。

構成：`src/host`（ホストアダプター）· `src/core`（使用状況、コンテキスト、クォータ、プロジェクト）· `src/agents`（タスクセンター）· `src/native`（拡張モード）· `src/update`（アップデーター）· `src/platform`（プラットフォームアダプター）· `src/installer`（インストーラー）· `src/server`（HTTP サービスとストレージ）· `src/cli`（コマンドライン、MCP、MCP App）· `ui/src`（インターフェース）· `tests`（vitest）。

## プライバシーとセキュリティ

- お使いのコンピューター上でのみ動作し、**テレメトリはありません**。チャット履歴、ソースコード、アカウントデータはアップロードされません。
- 既定でオンになっているネットワークアクセスは 1 種類だけです：アップデートの確認（GitHub の公開リリース一覧とリリースファイル。オフにできます）。それ以外はすべて、あなたがオンにするかクリックしたときだけ行われます：為替レートを求めたときの `api.frankfurter.dev`（送るのは通貨コードのみ）。モデルプロバイダーを設定して AI 機能をオンにすると、その機能が扱うテキストがあなたの入力したエンドポイントに送られます。プロキシの接続テスト。外部サブエージェントでは、あなた自身の Codex CLI / Claude Code CLI が自らネットワークに接続します。バックグラウンド読み取りでは、Antigravity デスクトップ版のサービス（予備は `agy`） が Antigravity 自身のクライアントとしてほかのアカウントのクォータを読み取ります。SSH へのサインイン同期、リモートの読み取り、設定の同期では、あなた自身の `ssh` が指定したホストに接続します。
- アップデートはこのリポジトリの GitHub Releases からのみ取得します：SHA-256 と Ed25519 署名を検証（有効な署名のないリリースはインストールしません）、ダウングレードは拒否、厳格に展開（パストラバーサル、リンク、圧縮爆弾を防止）、専用のバージョンフォルダーにインストール、パッケージ内のスクリプトは一切実行せず、失敗時は自動でロールバックします。
- ZeroG 自身のサービスは `127.0.0.1` のみで待ち受け、プラグインモードではすべてのリクエストにホストのトークンまたはローカルトークン（後述）を要求します。ログはマスクされ（トークン、キー、メールアドレス）、ファイルはモード 0600 でアトミックに書き込まれます。API キーとプロキシの認証情報はこのコンピューターから出ず、ログ、書き出し、診断情報、デバイス間の同期には含まれません。
- 既定では Antigravity に対して読み取り専用です。書き込むのは、あなたが確認した操作（エージェントの停止、スター / アーカイブ / 分岐、プロンプトの挿入、拡張モード、アカウントの切り替え、エージェントのルール）と、あなたがオンにした自動切り替えのときだけです。ZeroG があなたの代わりに何かを承認することはありません。
- ワンクリック切り替え用に保存したサインイン情報は、システムの資格情報ストア（Windows 資格情報マネージャー、macOS のログインキーチェーン、Linux の Secret Service）にだけ置かれます。キーリングのない Linux では、あなただけが読めるファイル（`~/.zerog/vault`）になります。バックグラウンド読み取りでは、デスクトップ版のサービスまたは `agy` がそのアカウントのサインイン情報だけを置いた一時フォルダーで動作し、終わるとフォルダーは削除されます。ZeroG は OAuth のシークレットを持たず、自分から Google に接続することもありません。
- コマンドライン、MCP サーバー、左サイドバーの入口、トレイアイコンは、`~/.zerog/endpoint.json` のローカルトークンで `127.0.0.1` の ZeroG に接続します。このファイルはあなただけが読め、起動のたびに新しくなり、終了時に削除されます。このファイルを読めるローカルのプログラムは、アカウントの切り替えを含む ZeroG のすべての API を呼び出せます。読み取り専用なのは MCP サーバーだけです。
- SSH ホストと WSL2 へのサインイン同期では、サインイン情報は標準入力だけを通り、こちら側でも相手側でもコマンドラインには現れません。SSH は鍵または ssh-agent だけを使います（パスワードは尋ねず、未知のホスト鍵は拒否します）。どの操作にも確認が必要で、ローカルのログ `~/.zerog/ssh-sync.json` にサインイン情報は含まれません。
- 拡張モードのデバッグポートはローカルでのみ待ち受け、Web ページからは接続できませんが、コンピューター上のほかのプログラムからは接続できます。お使いのコンピューターのソフトウェアを信頼できる場合にのみオンにしてください。Windows では、インターフェース言語に組み込みの翻訳がある場合、既定でオンの Antigravity の UI の翻訳がこのポートを Antigravity のショートカットに自動で追加します。不要な場合は 設定 → ネイティブ UI で翻訳をオフにしてください。

完全な監査：[docs/security.en.md](docs/security.en.md)。脆弱性の報告：[SECURITY.md](SECURITY.md)。

## FAQ

**ZeroG は Google の公式製品ですか？**
いいえ。ZeroG は独立したオープンソースプロジェクトで、Google との提携関係も、Google による推奨もありません。

**データをアップロードしますか？**
いいえ。テレメトリもサーバーもありません。既定ではアップデートの確認だけを行います（オフにできます）。為替レート、AI 補助、プロキシのテスト、Antigravity のバックグラウンド読み取り、SSH 同期は、あなたがオンにするかクリックしたときだけネットワークに接続し、AI のリクエストはあなたが設定したモデルプロバイダーにだけ送られます。

**Antigravity を変更しますか？**
Antigravity のインストールフォルダー、`config.json`、会話を変更することはありません。サインイン情報が変わるのは、アカウントを切り替えたとき（または自動切り替えをオンにしたとき）だけです。ウィンドウ内コンポーネントは拡張モードのときだけページに追加され、オフにすると消えます。

**アップデートで Antigravity は再起動しますか？**
いいえ。ZeroG は Antigravity に、ZeroG 自身の sidecar の再起動だけを依頼します。Antigravity のウィンドウや実行中のエージェントには影響しません。

**0.3.x からアップグレードするには？**
0.3.x には組み込みのアップデーターがありません。[パッケージ](#方法-1パッケージをダウンロード最も簡単)または[コマンドライン](#方法-3コマンドライン)で現在のバージョンを一度インストールしてください。それ以降のバージョンはアプリ内で案内されます。

**macOS や Linux で動きますか？**
インストールと実行はでき、インストーラーとアップデーターは CI でテストされており、拡張モードもどちらのシステムでもワンクリックで使えます。ただし、これらのシステムで実際の Antigravity と組み合わせての使用はまだ行われておらず、ワンクリックでのアカウント切り替えはこれらのシステムでは実験的です。[互換性](docs/COMPATIBILITY.md)を参照してください。報告を歓迎します。

**コストに「推定」と表示されるのはなぜですか？**
Antigravity はコストを報告しません。ZeroG はプロバイダーが公開している価格と実際のトークン数から計算し、価格の出所と基準を明記します。

**問題が起きたときは？**
まず [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) を確認し、それから該当するテンプレートで [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) を作成して、設定 → 診断 → 診断情報を書き出す で保存したファイルを添付してください。

## ロードマップ

次の予定：macOS、Linux、WSL2 で Antigravity と組み合わせて実行し（アカウントの切り替えと拡張モードを含む）「検証済み」にすること、新しい Antigravity バージョンへの追従、ネイティブスピーカーによるレビュー。検討中：自動化ルール、ネットワーク診断レポート、ローカルの週次レポート。すべての項目：[ROADMAP.md](ROADMAP.md)。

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
