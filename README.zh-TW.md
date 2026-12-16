[简体中文](README.md) | [English](README.en.md) | **繁體中文** | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
專為 <b>Google Antigravity</b> 打造的本機優先增強工具箱。<br>
額度與費用全鏈路觀測 · 失重動效與視窗增強 · 多帳號一鍵切換 · 免 TUN 獨立代理 · 12 種語言的 Antigravity 介面翻譯 · 可選 AI 助理
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#產品優勢"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 種介面語言"></a>
</p>

<p align="center">
  <a href="#核心亮點">核心亮點</a> ·
  <a href="#產品截圖">產品截圖</a> ·
  <a href="#失重動效">失重動效</a> ·
  <a href="#安裝與解除安裝">安裝</a> ·
  <a href="#隱私與安全">隱私與安全</a> ·
  <a href="docs/COMPATIBILITY.md">系統相容性</a> ·
  <a href="CHANGELOG.md">變更記錄</a>
</p>

---

## 核心亮點

- **額度與費用全鏈路觀測**：額度、Token、快取、上下文、首字延遲和費用估算集中在一個面板，每個數字都標明來源（官方 / 記錄 / 估算）；子代理、`agy` CLI 和安全預檢的呼叫也會計入。
- **原生融入 Antigravity**：從 Antigravity 左側欄一鍵開啟 ZeroG；增強模式下，額度光環、概覽面板、每則回覆的統計直接出現在 Antigravity 視窗裡，Antigravity 自身的介面也能翻譯成 12 種語言。
- **失重動效**：彗星光、琥珀色等待、相位粒子球——掃一眼就知道 Agent 在做什麼、是不是在等你。
- **多帳號與多開**：一鍵切換帳號，在背景讀取其他帳號的額度，額度偏低時提示或自動切換；多開實例；把登入同步到 SSH 主機和 WSL2。
- **免 TUN 獨立代理**：Antigravity 整體走 HTTP / HTTPS / SOCKS5 代理，帳密經本機中繼、不進命令列；連接埠偵測、連線測試、強制 HTTP/1.1。
- **可選 AI 助理（預設關閉）**：用你自己的模型供應商翻譯思考過程和側邊欄標題、`Tab` 補全、增強提示詞，或把任務交給本機的 Codex CLI / Claude Code CLI；金鑰只存在本機。

## 產品截圖

所有截圖都來自實際執行的 ZeroG 和真實的 Antigravity 資料；帳號、專案、對話標題、路徑和提交訊息皆已模糊處理。

![控制中心](screenshots/zh-CN/dashboard.png)

| | |
|---|---|
| ![用量分析](screenshots/zh-CN/usage.png)<br>**用量分析**：Token、快取、延遲與費用估算 | ![額度](screenshots/zh-CN/quota.png)<br>**額度**：剩餘、速度、用完預測 |
| ![帳號](screenshots/zh-CN/accounts.png)<br>**帳號**：方案、健康診斷、一鍵切換 | ![原生介面](screenshots/zh-CN/native-ui.png)<br>**原生介面**：Antigravity 視窗內的元件 |

<details>
<summary>展開其餘 6 個頁面的截圖</summary>

| | |
|---|---|
| ![上下文](screenshots/zh-CN/context.png)<br>**上下文**：視窗結構、成長與健康度 | ![工作階段](screenshots/zh-CN/sessions.png)<br>**工作階段**：搜尋、整理、分支與匯出 |
| ![任務中心](screenshots/zh-CN/tasks.png)<br>**任務中心**：原生 Agent 的執行、計畫與工具呼叫 | ![專案](screenshots/zh-CN/projects.png)<br>**專案**：對話、Token、Git 提交時間軸 |
| ![提示詞](screenshots/zh-CN/prompts.png)<br>**提示詞**：情境範本與歷史提示詞 | ![外觀](screenshots/zh-CN/appearance.png)<br>**外觀**：主題、動畫、密度、語言 |

</details>

## 失重動效

好看只是順帶：每一道光都在替你盯著 Agent。不用切回去翻記錄，掃一眼輸入框和側邊欄，就知道它在做什麼、是不是在等你。

![Agent 工作時，輸入框和側邊欄的對話亮起彗星光，輸入框下方的粒子球隨步驟變形，等待核准時整體轉為琥珀色](assets/showcase/zh-CN/running.gif)

- **彗星光**：Agent 工作時，一顆彗星沿著輸入框邊框繞行，側邊欄裡對應的對話同步亮起，並顯示已執行時間和計畫進度。光只在邊框上和邊框外，不會蓋住你正在輸入的文字。
- **琥珀色就是在等你**：停在需要你核准的一步時，光和計時一起轉成琥珀色，邊框緩慢呼吸。好幾個對話同時在跑，哪一個在等你一眼就看得出來。
- **相位粒子球**：輸入框下方由 9 個粒子組成的小球，隨 Agent 目前這一步變換形態，旁邊寫著它正在讀的檔案或正在跑的指令。

<p align="center">
  <img src="assets/showcase/zh-CN/phase-orb.gif" width="600" alt="相位粒子球的九種形態：思考中、讀取、搜尋、編輯、執行指令、瀏覽網頁、呼叫 MCP、更新計畫、等你核准">
</p>
<p align="center"><sub>九種形態放大 6 倍；每格下方的小球是它在輸入框下的實際大小（16 px）。</sub></p>

| ![五套配色](assets/showcase/zh-CN/palettes.gif) | ![額度光環](assets/showcase/zh-CN/quota-halo.gif) |
|---|---|
| **五套配色、三段強度**：星軌、曙光、青嵐、素墨，或跟隨 Antigravity 的主題色；強度分輕、標準、醒目，速度可在 50%–200% 之間調整。 | **額度光環**：輸入框邊緣的細線就是所選模型的剩餘額度（Agent 工作時讓位給彗星光），從頂部正中向兩側縮短；剩不到一半時變暖色，快用完時變紅。也可以顯示兩圈：內圈是較短的額度視窗，外圈是較長的。 |

這些動效屬於增強模式：開啟增強模式後預設全部開啟，每一項都能在 設定 → 原生介面 裡單獨關閉。系統開啟「減少動態效果」時彗星不再移動，只留下靜止的邊框色；Antigravity 視窗最小化時動畫會暫停。

<sub>動圖由 ZeroG 自己的視窗內程式碼即時算繪並錄製；背後的 Antigravity 介面是簡化示意，對話標題、檔名和指令都是範例。</sub>

## 核心功能

### ZeroG 面板（Antigravity 左側欄或輔助面板）

ZeroG 在 Antigravity 左側欄有自己的入口（外掛內建的 MCP App `zerog_panel`），點一下就會在 Antigravity 裡以整頁開啟；也可以照舊在輔助面板裡開啟。

| 頁面 | 內容 |
|---|---|
| 控制中心 | 連線狀態、帳號與方案、目前模型、執行中的工作階段、剩餘額度與重設倒數、今日與 7/30 天 Token、快取命中率、首字延遲與輸出速度、用量趨勢、活動熱度圖、模型分布；卡片可排序、隱藏 |
| 用量分析 | 輸入 / 輸出 / 推理 / 快取 Token，從每小時到每年；依模型、工作階段、專案、帳號交叉篩選；逐次呼叫的請求記錄（標出重試、快取失效、上下文壓縮）；子代理（Antigravity 卸載後仍會計入）、`agy` CLI 與安全預檢呼叫；以內建官方價格估算費用，支援 16 種幣別；CSV / JSON 匯出；可選的多裝置與 SSH 遠端彙總 |
| 上下文 | 視窗佔用、依 Antigravity 官方分類的結構、成長曲線、佔用最多的訊息、健康度、預計還能聊幾輪（附依據） |
| 額度 | 每個額度組各時間窗的剩餘量與重設時間、歷史、依最近速度的用完預測、低額度提醒 |
| 工作階段 | Antigravity 官方搜尋 + 本機全文索引、篩選、星號 / 釘選 / 封存、標籤與群組、從任一輪建立分支、Markdown / JSON 匯出、批次管理 |
| 任務中心 | 原生 Agent / 子 Agent 的執行中、等待核准、閒置狀態；平行時間軸；Agent 自己寫的計畫；工具呼叫時間軸與失敗原因；MCP 與背景任務；確認後透過官方 API 停止 |
| 帳號 | 目前帳號、記錄過的帳號與上次額度讀數、備註與群組、健康診斷；**一鍵切換帳號**（Windows；macOS、Linux 為實驗性）；透過 Antigravity 桌面版服務（備用工具為 `agy`） 在背景讀取未登入帳號的額度（預設關閉）；額度偏低時提示或自動切換到剩餘最多的已儲存帳號；每個帳號各自的代理伺服器；把登入同步到 SSH 主機 |
| 多開實例 | 並排執行多個 Antigravity 視窗，每個都有自己的資料目錄（`--user-data-dir`）、名稱、啟動時開啟的資料夾、代理伺服器和額外參數；所有實例共用同一個 Google 登入，分開的是專案和設定，不是帳號 |
| 專案 | 依工作區彙總對話、Token、估算費用、Git 提交與增刪行數、活動時間軸 |
| 提示詞 | 10 個內建情境範本、自訂範本、`{{變數}}`、專案專屬範本、歷史提示詞；只放進輸入框，從不替你送出 |
| 更新中心 | 從 GitHub Releases 檢查新版本、一鍵更新、進度、更新記錄；新版本啟動失敗時自動回復，手動回到舊版本用 `--restore` |
| 設定 | 18 種介面語言、主題、動畫、密度、系統匣 / 選單列圖示、原生介面、網路與代理、AI 輔助與模型、代理規則、命令列與 MCP、價格與幣別、隱私與多裝置（SSH 遠端、WSL2）、更新、診斷（含相容性檢查）、設定匯入匯出與備份 |

在任何地方按 `Ctrl/⌘ + K` 都能開啟命令面板。

### Antigravity 視窗裡（增強模式）

每一項都能單獨開關，出錯時會自動停用，關閉即還原：

- **輸入框與額度**：額度電池和額度卡、**額度光環**、7 天平均配速參考與 Gemini 雙視窗額度、模型選單裡的額度；上下文提醒與可選的上下文目標（256K / 500K / 1M）、串流輸出卡住提醒。
- **概覽與對話**：概覽面板（本輪任務、計畫與逐步執行軌跡、上下文、子代理用量，視窗變窄時可固定）；對話統計（Git 分支與變更、輪數 / Token / 費用 / 速度走勢）；每則回覆下方的模型、Token、快取命中、估算費用和每次呼叫的快取明細；思考區塊預設展開、MCP 卡片完成後自動收合。
- **側邊欄**：執行狀態與動效（計時、計畫進度、等待核准）、標題前的建立日期、置頂的進行中群組、每個專案預設顯示的筆數、視窗標題未讀數；把資料夾拖到側邊欄即可新增專案。
- **編輯與檔案**：就地編輯訊息（從該步建立分支）；拖放或貼上的大型檔案自動轉為原生檔案參照、長文字貼上為檔案；檔案膠囊和 `file://` 連結的懸停工具列（預覽、用預設程式開啟、在檔案管理員中顯示、複製路徑、插入輸入框）；離線預覽 `.xlsx` / `.csv` / `.tsv` / `.docx` 和沙箱中的本機 `.html`；檔案右鍵選單。
- **搜尋與 Git**：在 Antigravity 原生搜尋框裡加入本機全文結果；Git 分支搜尋與一鍵切換。
- **外觀與操作**：主題預設（`native` / `oled` / `grayscale` / `nord` / `warm`）與自訂強調色、圓角、CSS；本機字型選擇器；視窗內命令面板（`Ctrl/⌘ + Shift + K`）、標題列快速操作與今日用量、自訂快速鍵；匯出對話（Markdown / JSON，可包含工具呼叫與思考過程）。
- **Antigravity 介面翻譯**（12 種語言）：選單、設定、對話方塊、核准、額度與方案頁面，時間和日期依本機格式顯示，可加入自訂詞典；對話、程式碼、檔名和你自己的標題保持原樣。

### 網路與代理（免 TUN）

設定 → 網路與代理：讓整個 Antigravity 走 HTTP、HTTPS、SOCKS5 或 SOCKS5h 代理，不需要開啟系統層級的 TUN。帶使用者名稱和密碼的代理會經由 ZeroG 在 `127.0.0.1` 上的中繼轉發，帳密不會出現在啟動參數、捷徑、記錄、匯出或同步裡。可以偵測本機常見的代理連接埠、即時測試連線，並強制 HTTP/1.1（`--disable-http2` + `GODEBUG=http2client=0`）避開部分代理下 HTTP/2 的卡頓；儲存後可一鍵以代理重新啟動 Antigravity，或把代理寫進桌面啟動器。每個帳號、每個多開實例也可以有自己的代理。

### AI 助理與外部子智能體（預設關閉）

設定 → AI 輔助與模型：接入你自己的模型供應商（OpenAI Chat、OpenAI Responses、Anthropic、Gemini，也可以填寫相容的閘道網址），再依需要開啟思考過程翻譯、外語側邊欄標題翻譯（關閉即還原）、輸入框 `Tab` 補全、提示詞增強按鈕；也可以把一個獨立任務交給本機安裝的 Codex CLI、Claude Code CLI 或自訂模型。API 金鑰只存在本機、在介面上遮蔽顯示，不會進入記錄、匯出和多裝置同步。不設定就不會發出任何請求；ZeroG 的觀測與增強功能從不依賴這些功能。

### 代理規則（預設關閉）

為 Antigravity 的代理加上兩個工作習慣：「階段回報」和「高效搜尋與讀取」。依照 Antigravity 文件的做法，寫在 ZeroG 自己外掛目錄的 `rules/` 裡，關閉即刪除；不改寫 Antigravity 的請求，也不影響核准流程。

### 命令列與 MCP

ZeroG 執行時，終端機裡的 `zerog` 指令可以查看狀態、額度、帳號、用量和執行中的任務（`status`、`quota`、`accounts`、`usage`、`tasks`，都可加 `--json`），`zerog switch <帳號> --yes` 切換帳號；唯讀的 MCP 伺服器 `zerog-mcp` 把同樣的資料提供給其他程式設計 Agent，不能做任何修改。啟動器在 `~/.zerog/bin`（由 Antigravity 啟動的已安裝 ZeroG 寫入）；設定 → 代理 → 命令列與 MCP 會顯示它們的路徑和一段可複製的 MCP 設定。左側欄入口是 ZeroG 外掛內建的 MCP App，在外掛自己的 `mcp_config.json` 裡宣告；ZeroG 從不修改 Antigravity 或其他程式的 MCP 設定。

### 擴充生態

其他外掛可以依照 [擴充介面規範](docs/EXTENSIONS.md) 和 ZeroG 共存：用 `[data-zg-ext-root]` 標記自己的節點，ZeroG 就不會翻譯或重繪它們；沿用 `--zg-*` 主題變數即可跟隨 ZeroG 的主題預設。收錄清單請見 [plugins/registry.json](plugins/registry.json)。

## 產品優勢

- **專注 Antigravity**：核心觀測與增強只服務 Antigravity，所有資料都來自它自己的 API 和本機檔案；不做通用的多 IDE 管理面板。可選的 AI 助理和外部子智能體預設關閉，只在你主動設定後啟用。
- **資料可信**：每個數字都標明來源——**官方**（語言伺服器直接回傳）、**記錄**（解析本機記錄檔）、**估算**（寫明依據和範圍）。不捏造 Token、額度、費用或進度。
- **本機優先、無遙測**：不上傳聊天記錄、原始碼或帳號資訊。
- **不破壞宿主**：視窗元件出錯時自動停用；從不修改 Antigravity 的安裝目錄、`config.json` 或對話，登入狀態只在切換帳號時更換（你手動切換，或你開啟的自動切換）。
- **跟得上 Antigravity 更新**：Antigravity 升級後，ZeroG 會自動做一次唯讀的相容性檢查（設定 → 診斷 → 相容性）；在尚未驗證的版本上先暫停切換帳號，對應的視窗部件找不到時，相關元件會自動停用。
- **安全的自動更新**：只信任官方 GitHub Releases，以 SHA-256 檢查碼和 Ed25519 簽章驗證（沒有有效簽章的發行版本不安裝），安裝在正在執行的版本旁邊，失敗時自動回復，從不結束 Antigravity 或正在執行的 Agent。
- **輕量**：背景程序閒置時約佔單核 0.1%，記憶體約 60–90 MB；視窗元件每次繪製約 1.6 ms（[實測資料](docs/performance.md)）。
- **18 種語言**：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Italiano、Tiếng Việt、Türkçe、Polski、Čeština、العربية（由右至左排版）、Bahasa Indonesia、ไทย；面板和 Antigravity 視窗裡的元件都已翻譯，預設跟隨系統語言。Antigravity 自身的介面（增強模式）內建 12 種語言的翻譯：简体中文、繁體中文、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Tiếng Việt、Türkçe、ไทย；每個 Antigravity 版本新增的介面文字都會補進這 12 種語言。

## 安裝與解除安裝

### 環境需求

> - **Antigravity** 2.38 或更新版本，且至少啟動過一次（已驗證 2.38.0）。
> - **Windows** 10 / 11（x64）；**macOS** 11+（Apple Silicon、Intel）；**Linux**：Ubuntu 22.04 / 24.04 LTS 在 CI 中測試，其他發行版為實驗性；**WSL2**：實驗性，ZeroG 要裝在 Antigravity 實際執行的那一側。
> - **Node.js**：發行套件不需要另外安裝——沒有 Node.js 22.13+ 時，安裝程式會使用 Antigravity 內建的執行環境（只讀取，不修改）。從原始碼建置需要 Node.js 22.13+ 和 pnpm。
> - **不需要** `npm install`，**不需要**系統管理員 / root 權限（`.deb` 只有 `apt install` 這一步需要 `sudo`）。
> - **網路**：只在下載時需要；ZeroG 本身離線執行，檢查更新時會連線到 `api.github.com`（可關閉），其他連網都要你主動開啟，請見 [隱私與安全](#隱私與安全)。
>
> 各系統的測試情況請見 [系統相容性](#系統相容性)。

### 方式一：下載安裝套件（最簡單）

從 [最新發行版本](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest) 下載對應系統的檔案：

| 系統 | 檔案 | 安裝方式 |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | 按兩下執行 |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | 開啟後按兩下 `Install ZeroG.command` |
| macOS（Homebrew） | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`，然後每位使用者自行執行 `zerog-agy-install` |
| 其他 Linux、WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | 解壓縮後執行 `./install.sh`（見方式三） |

它們執行的是同一個安裝程式，都列在發行版本附帶簽章的 `SHA256SUMS.txt` 裡。安裝套件沒有 Authenticode / Apple 簽章，第一次開啟時 Windows SmartScreen 或 macOS Gatekeeper 會請你確認，做法請見 [docs/INSTALL.md](docs/INSTALL.md#packages)。

### 方式二：交給 Agent 自動安裝

把下面這段話傳給 Antigravity 的 Agent（或你使用的任何本機程式設計 Agent）：

```text
請在這台電腦上安裝（或更新）ZeroG-AGY-Toolkit（Google Antigravity 的外掛）。
嚴格依照 https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md 執行：
1. 先閱讀 ZeroG 的 README 和這份安裝指南；
2. 檢查作業系統、是否在 WSL 中，以及 Antigravity 的設定目錄是否存在；
3. 檢查必要的相依套件（Node.js 可選，Linux 需要 unzip），不要自行安裝任何東西；
4. 只從 github.com/swttttt/ZeroG-AGY-Toolkit/releases 取得最新穩定版；
5. 用 SHA256SUMS.txt 驗證壓縮檔的 SHA-256 檢查碼，不一致就停止並告訴我；
6. 先用安裝套件內附的安裝程式執行 --doctor（Windows 為 -Doctor），再正式安裝；
7. 保留我現有的 ZeroG 設定、帳號記錄、歷史對話和其他外掛；
8. 不修改 Antigravity 的程式檔案和設定，不關閉或重新啟動 Antigravity 和正在執行的 Agent；
9. 不把下載的內容直接用管線交給 shell 執行，不使用系統管理員權限；
10. 安裝後再執行一次 doctor，檢查版本以及外掛是否已載入；
11. 向我回報：安裝的版本、被取代的版本、備份位置，以及我還需要做的事（例如在 Customizations 裡啟用外掛，或重新啟動 ZeroG 的 Sidecar）。
```

Agent 應遵守的完整規則與每一步的指令，請見 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)。

### 方式三：命令列安裝

下載最新穩定版、驗證 SHA-256、解壓縮並安裝。展開對應的系統：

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

`-ExecutionPolicy Bypass` 只對這一個 PowerShell 程序有效，不會修改系統設定。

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

ZeroG 必須裝在 Antigravity 實際執行的那一側。先檢查環境，再依提示選擇：

```sh
./install.sh --doctor                 # 在解壓縮後的目錄裡執行：檢查 WSL 和兩側的 Antigravity
./install.sh --target windows         # Antigravity 執行在 Windows 上（專案放在 WSL 裡也屬於這種情況）
./install.sh --target linux           # Antigravity 執行在這個 WSL 發行版裡（WSLg）
```

不帶 `--target` 時，若安裝程式發現 Antigravity 只在 Windows 上，會說明原因並停止，不會裝進 Linux 檔案系統；兩側都有時會請你選擇。

</details>

**首次安裝後在 Antigravity 裡啟用**（ZeroG 不會替你更改 Antigravity 的設定）：開啟 Antigravity → **Customizations**（或開啟 `customization://zerog`）→ 啟用 **ZeroG-AGY-Toolkit** 外掛及其 Sidecar → 從左側欄入口或輔助面板開啟 ZeroG。

**覆蓋安裝**：再次執行安裝程式即為更新——ZeroG 的設定和記錄會保留（位於 `~/.gemini/antigravity/sidecar_data/zerog`）、Antigravity 的對話和其他外掛不受影響、被取代的版本會備份到 `~/.zerog/backups`；Antigravity 正在執行時，新版本會裝在舊版本旁邊，只重新啟動 ZeroG 自己的服務，不需要重新啟動 Antigravity。用 `-Doctor` / `--doctor` 驗證安裝，用 `-Restore` / `--restore` 還原最近一次的備份。詳見 [docs/INSTALL.md](docs/INSTALL.md)。

### 更新與解除安裝

**更新**（0.4.0 起）：ZeroG 啟動約 90 秒後、之後每小時檢查一次官方 GitHub Releases。發現新版本時，面板右下角會顯示「有新版本可用」，可以選擇 **立即更新**、**稍後提醒** 或 **檢視變更記錄**；也可以在 側邊欄 → 更新中心 或 設定 → 更新 裡手動檢查。在 Antigravity 視窗裡，新版本會以按鈕出現在標題列，並自動彈出一次更新卡片：兩個版本號、發布時間、依介面語言顯示的更新重點、安裝套件是否已簽章和大小；按下 **立即更新** 後，卡片會顯示總進度和四個步驟（下載、驗證、安裝、重新啟動），標題列按鈕則顯示進度環；**稍後** 隱藏一天，**略過此版本** 不再提示這個版本。更新流程為：下載 → 驗證 SHA-256 和 Ed25519 簽章 → 備份 → 安裝在正在執行的版本旁邊 → 只重新啟動 ZeroG 服務；新版本無法載入、啟動後當機或自我檢查失敗時，會自動回到上一個版本。上一個版本會保留到下一次更新確認健康為止，在 設定 → 更新 裡用 **回復到 v…** 即可回到該版本（資料維持現狀）；`~/.zerog/backups` 裡的完整備份也仍會保留，要重新安裝這份備份：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x 沒有內建更新功能，請依上面的方式手動安裝一次 0.4.0。更新機制、設定項目和失敗處理請見 [docs/UPDATE.md](docs/UPDATE.md)。

**解除安裝**（在解壓縮後的發行套件目錄裡執行）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows：保留 ZeroG 的設定與記錄
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows：一併刪除
```

```sh
./uninstall.sh                     # macOS / Linux：保留 ZeroG 的設定與記錄
./uninstall.sh --remove-data       # macOS / Linux：一併刪除
./uninstall.sh --target windows    # WSL2：解除安裝裝在 Windows 一側的 ZeroG
```

解除安裝會把外掛目錄移到 `~/.zerog/backups`（可用 `--restore` 還原）、還原 ZeroG 改過的 Antigravity 捷徑（Windows）、刪除 ZeroG 建立的啟動器（macOS）、刪除一鍵切換所儲存的登入資訊（Windows 認證管理員裡的 `zerog-agy:*`；macOS 鑰匙圈和 Linux 金鑰圈裡服務名稱為 `zerog-agy` 的項目；沒有金鑰圈時的 `~/.zerog/vault`），並關閉系統匣圖示、刪除 `~/.zerog/bin` 裡的命令列啟動器。**不會動到** Antigravity 的對話、`config.json`、它自己的登入狀態或其他外掛。Homebrew 用 `brew uninstall --cask zerog-agy-toolkit`，`.deb` 則先由每位使用者執行 `zerog-agy-uninstall`。詳見 [docs/UNINSTALL.md](docs/UNINSTALL.md)。

## 系統相容性

| 系統 | 狀態 | 說明 |
|---|---|---|
| Windows 11 x64 | **已驗證** | 維護者日常搭配 Antigravity 2.38.0 使用；CI 測試 |
| Windows 10 x64 | **CI** | Windows Server 2022 執行器 |
| macOS 11+ Apple Silicon | **CI** | 安裝程式、更新程式、服務在 CI 中測試；尚未在 Mac 上搭配 Antigravity 實測 |
| macOS 11+ Intel | 實驗性 | CI 沒有 Intel 執行器 |
| Ubuntu 22.04 / 24.04 x64 | **CI** | 尚未搭配 Linux 版 Antigravity 實測 |
| 其他 Linux、ARM | 實驗性 | |
| WSL2 | 實驗性 | 情境偵測與 `--target` 已實作，尚未在 WSL2 機器上實測 |

**已驗證** = 維護者搭配真實的 Antigravity 使用；**CI** = 安裝程式、應用程式內更新（端對端）和 ZeroG 服務每次都會在 GitHub Actions 的該系統上測試；**實驗性** = 已實作、未測試。一鍵切換帳號在 Windows 上已驗證，在 macOS 和 Linux 上為實驗性（只以模擬環境測試過，尚未搭配真實的 Antigravity 實測）；增強模式在 macOS 上支援一鍵重新啟動、「Antigravity (ZeroG)」啟動器和可選的冷啟動自動重新啟動，在 Linux 上支援一鍵重新啟動和 XDG `.desktop` 啟動器，兩者都還沒有搭配真實的 Antigravity 實測。依功能區分的完整對照表請見 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 設定說明

所有設定都在 ZeroG 的 **設定** 頁，可以跨分組搜尋；匯入前會列出將變更的項目，覆蓋前會自動保留副本（最近 10 份）。

| 設定 | 預設 | 說明 |
|---|---|---|
| 外觀 | 跟隨系統 | 主題、動畫、資訊密度、介面語言（預設跟隨系統的顯示語言；ZeroG 沒有時用英文） |
| Antigravity 介面翻譯 | 開啟 | 翻譯成 ZeroG 的介面語言（內建 12 種）；和視窗元件一樣，需要以除錯連接埠啟動 Antigravity；Windows 上安裝後需重新啟動一次 |
| 原生介面（增強模式） | 關閉 | 需要 Antigravity 以 `--remote-debugging-port=0` 啟動：一鍵重新啟動進入、在 Windows 為捷徑加上參數、macOS 的「Antigravity (ZeroG)」啟動器或冷啟動自動重新啟動（關閉）、Linux 的 `.desktop` 啟動器，或手動啟動；每個視窗元件可單獨開關，主題預設與自訂 CSS |
| 網路與代理 | 關閉 | 獨立代理（http / https / socks5 / socks5h，可帶帳密）、本機連接埠偵測、連線測試、強制 HTTP/1.1、以代理重新啟動或寫入啟動器 |
| AI 輔助與模型 | 關閉 | 自訂模型供應商與金鑰（只存在本機）、思考過程翻譯、標題翻譯、`Tab` 補全、提示詞增強、外部子智能體 |
| 代理規則 | 關閉 | 階段回報、高效搜尋與讀取 |
| 費用估算 | 內建官方價格 | 計價基準、自訂價格表、16 種幣別與匯率（手動填寫，或視需要取得歐洲央行參考匯率） |
| 隱私與資料 | 本機 | 本機搜尋索引、多裝置彙總與設定同步（關閉）、`agy` CLI 與安全預檢用量、SSH 遠端用量（遠端不需安裝 ZeroG）、WSL2 登入同步 |
| 更新 | 自動檢查、穩定版、1 小時 | 通道（穩定版 / 測試版）、間隔、下載前先通知、下載後自動安裝（關閉）、失敗時自動回復（開啟）、更新記錄 |
| 診斷 | — | 連線檢查、相容性檢查、效能、匯出診斷包（不含對話、提示詞、電子郵件和憑證） |

資料位置：外掛在 `~/.gemini/config/plugins/zerog`；ZeroG 的設定與記錄在 `~/.gemini/antigravity/sidecar_data/zerog`；備份、更新下載與增強模式狀態在 `~/.zerog`。

## 技術架構

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["語言伺服器<br>(Connect RPC)"]
    WIN["Antigravity 視窗"]
    SC["Sidecar 宿主"]
  end
  subgraph Z["ZeroG 外掛 (zerog)"]
    BOOT["引導程式<br>sidecars/hub/main.mjs"]
    APP["目前版本<br>app/{版本}/server.mjs"]
    UI["ZeroG 面板<br>React 19"]
    MCPAPP["左側欄入口<br>MCP App"]
    NAT["視窗元件<br>(增強模式)"]
    UPD["更新程式"]
  end
  GH["GitHub Releases"]
  SC -->|啟動| BOOT -->|active.json| APP
  APP -->|唯讀查詢| LS
  APP --> UI
  MCPAPP -->|本機權杖| APP
  APP -->|CDP 迴路連接埠| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|新版本槽 + 重新啟動 Sidecar| SC
```

- **服務端**：TypeScript、Node.js 22.13+（由 Antigravity 內建的執行環境啟動），只監聽 `127.0.0.1`，每個請求都需要宿主核發的權杖；宿主資料經 zod 寬鬆模式驗證，相容性問題會在診斷頁標示出來。
- **介面**：React 19、Vite、純 SVG 圖表、設計權杖、18 種語言（型別檢查確保每種語言的鍵完全一致）。
- **增強模式**：透過 Antigravity 自己的偵錯連接埠，在隔離環境（isolated world）中放入元件；介面元素的選擇器集中在 `src/shared/host-anchors.ts`。
- **版本槽**：每個版本裝在 `sidecars/hub/app/<版本>/`，引導程式依 `active.json` 啟動；新版本會先進入觀察期，確認健康後才轉正，否則自動退回。
- **平台適配層**（`src/platform/`）：系統偵測、路徑、磁碟空間、ZeroG 服務重新啟動都集中在一處。

目錄：`src/host`（宿主適配）· `src/core`（用量、上下文、額度、專案）· `src/agents`（任務中心）· `src/native`（增強模式）· `src/update`（更新程式）· `src/platform`（平台適配）· `src/installer`（安裝程式）· `src/server`（HTTP 服務與儲存）· `src/cli`（命令列、MCP 與 MCP App）· `ui/src`（介面）· `tests`（vitest）。

## 隱私與安全

- 預設只在本機執行，**沒有遙測**；不上傳聊天記錄、原始碼或帳號資訊。
- 預設開啟的連網只有一種：檢查更新（GitHub 公開的發行清單與發行檔案，可關閉）。其餘都只在你開啟或點擊時發生：取得匯率時連線到 `api.frankfurter.dev`（只帶幣別代碼）；設定模型供應商並開啟 AI 功能後，相應的文字會送往你填寫的端點；代理連線測試；外部子智能體由你本機的 Codex CLI / Claude Code CLI 自行連網；在背景讀取額度時，Antigravity 桌面版服務（備用工具為 `agy`） 以 Antigravity 自己的用戶端身分讀取其他帳號的額度；SSH 登入同步、遠端讀取和設定同步由你自己的 `ssh` 連線到你指定的主機。
- 更新只來自本儲存庫的 GitHub Releases：驗證 SHA-256 檢查碼和 Ed25519 簽章（沒有有效簽章的發行版本一律不安裝）、拒絕降級、嚴格解壓縮（防範路徑穿越、符號連結、壓縮炸彈）、安裝在獨立的版本目錄、不執行套件裡的任何指令碼、失敗時自動回復。
- ZeroG 自己的服務只監聽 `127.0.0.1`，外掛模式下每個請求都需要宿主權杖或本機權杖（見下）；記錄寫入前會遮蔽權杖、金鑰和電子郵件；檔案以原子方式寫入，權限為 0600。API 金鑰和代理帳密只存在本機，不會進入記錄、匯出、診斷包或多裝置同步。
- 對 Antigravity 預設唯讀；只有你確認過的操作（停止 Agent、星號 / 封存 / 分支、插入提示詞、增強模式、切換帳號、代理規則）和你開啟的自動切換才會寫入。ZeroG 從不替你核准任何操作。
- 一鍵切換所儲存的登入資訊只放在系統的認證儲存區（Windows 認證管理員、macOS 登入鑰匙圈、Linux 的 Secret Service）；Linux 上沒有金鑰圈時，存成只有你能讀取的檔案（`~/.zerog/vault`）。背景讀取時，桌面版服務或備用工具 `agy` 在一個只放了該帳號登入資訊的暫存目錄裡執行，用完即刪；ZeroG 不持有 OAuth 密鑰，也不自己連線到 Google。
- 命令列、MCP 伺服器、左側欄入口和系統匣圖示以 `~/.zerog/endpoint.json` 裡的本機權杖連線到 `127.0.0.1` 上的 ZeroG；這個檔案只有你能讀取，每次啟動重新產生，結束時刪除。能讀到它的本機程式可以呼叫 ZeroG 的所有 API，包括切換帳號；其中只有 MCP 伺服器是唯讀的。
- SSH 和 WSL2 的登入同步只經由標準輸入傳送，不會出現在本機或遠端的命令列上；SSH 只用金鑰或 ssh-agent（從不詢問密碼，拒絕未知的主機金鑰）。每個操作都需要確認；本機記錄 `~/.zerog/ssh-sync.json` 不含登入資訊。
- 增強模式的偵錯連接埠只監聽本機，網頁無法連線；但本機的其他程式可以連線，請只在信任本機軟體時開啟。在 Windows 上，介面語言有內建翻譯時，預設開啟的 Antigravity 介面翻譯會自動為 Antigravity 的捷徑加上這個連接埠參數；不需要時請在 設定 → 原生介面 關閉介面翻譯。

完整稽核請見 [docs/security.md](docs/security.md)，漏洞回報方式請見 [SECURITY.md](SECURITY.md)。

## FAQ

**ZeroG 是 Google 官方產品嗎？**
不是。ZeroG 是獨立的開源專案，與 Google 沒有隸屬或背書關係。

**會上傳我的資料嗎？**
不會。沒有遙測，也沒有伺服器。預設只檢查更新（可關閉）；匯率、AI 助理、代理測試、Antigravity 背景讀取和 SSH 同步都只在你開啟或點擊時連網，AI 請求只會送往你自己設定的模型供應商。

**會修改 Antigravity 嗎？**
不會修改它的安裝目錄、`config.json` 或對話；它的登入狀態只在你切換帳號（或開啟自動切換）時更換。視窗元件只在增強模式下注入頁面，關閉即還原。

**更新時需要重新啟動 Antigravity 嗎？**
不需要。ZeroG 只請 Antigravity 重新啟動 ZeroG 自己的 Sidecar；Antigravity 視窗和正在執行的 Agent 都不受影響。

**從 0.3.x 要怎麼升級？**
0.3.x 沒有內建更新功能：請用 [安裝套件](#方式一下載安裝套件最簡單) 或 [命令列](#方式三命令列安裝) 安裝一次新版本，之後的版本會在應用程式內提示。

**macOS / Linux 能用嗎？**
可以安裝和使用，安裝程式與更新程式都在 CI 中測試，增強模式在兩個系統上也都能一鍵重新啟動進入；但還沒有在這些系統上搭配真實的 Antigravity 實測，一鍵切換帳號在這兩個系統上是實驗性的。請參考 [相容性](docs/COMPATIBILITY.md)，也歡迎回饋。

**費用為什麼標示「估算」？**
Antigravity 不會回傳費用。ZeroG 用官方公布的價格和實際的 Token 數計算，並寫明價格來源與計價基準。

**出問題怎麼辦？**
先看 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)；再到 [Issues](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) 選擇對應的範本回報，並附上診斷包（設定 → 診斷 → 匯出診斷包）。

## Roadmap

下一步：在 macOS、Linux 與 WSL2 上搭配 Antigravity 實測（包括一鍵切換帳號和增強模式）並升級為「已驗證」、跟進 Antigravity 新版本、母語譯者校對。考慮中：自動化規則、網路診斷報告、本機週報。完整內容請見 [ROADMAP.md](ROADMAP.md)。

## Contributing

歡迎貢獻！開始之前請閱讀 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [行為準則](CODE_OF_CONDUCT.md)。

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + 介面 127.0.0.1:47811（以唯讀方式連線本機的 Antigravity）
pnpm check    # lint + 型別檢查 + 測試 + 建置 + 冒煙測試
pnpm e2e      # 端對端更新測試
```

## License

[MIT](LICENSE) © ZeroG-AGY-Toolkit contributors

## Acknowledgements

- [Google Antigravity](https://antigravity.google/)——ZeroG 所增強的對象。Google 和 Antigravity 是 Google LLC 的商標；ZeroG 與 Google 沒有隸屬關係。
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools)——本 README 與安裝說明的編排方式參考了它的結構（未使用其程式碼、指令或素材）。
- 開源相依套件：[React](https://react.dev/)、[Vite](https://vite.dev/)、[esbuild](https://esbuild.github.io/)、[zod](https://zod.dev/)、[Lucide](https://lucide.dev/)、[Vitest](https://vitest.dev/)、[TypeScript](https://www.typescriptlang.org/)、[pnpm](https://pnpm.io/)。
- 徽章由 [Shields.io](https://shields.io/) 提供；行為準則參考 [Contributor Covenant](https://www.contributor-covenant.org/)。
