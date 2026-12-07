**简体中文** | [繁體中文](README.zh-TW.md) | [English](README.en.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="ZeroG 标志">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
专为 Google Antigravity 打造的高级、本地优先增强工具箱。<br>
额度、Token 用量、上下文、会话、原生 Agent 任务、账号和项目集中在一个面板里，并可直接增强 Antigravity 自己的窗口。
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

## 产品截图

所有截图都来自真实运行的 ZeroG 和真实的 Antigravity 数据；账号、项目、会话标题、路径和提交信息已模糊处理。

![控制中心](screenshots/zh-CN/dashboard.png)

| | |
|---|---|
| ![用量分析](screenshots/zh-CN/usage.png)<br>**用量分析**：Token、缓存、延迟与费用估算 | ![上下文](screenshots/zh-CN/context.png)<br>**上下文**：窗口结构、增长与健康度 |
| ![额度](screenshots/zh-CN/quota.png)<br>**额度**：剩余、速度、用完预测 | ![会话](screenshots/zh-CN/sessions.png)<br>**会话**：搜索、整理、分支与导出 |
| ![任务中心](screenshots/zh-CN/tasks.png)<br>**任务中心**：原生 Agent 的运行、计划与工具调用 | ![账号](screenshots/zh-CN/accounts.png)<br>**账号**：套餐、健康诊断、一键切换 |
| ![项目](screenshots/zh-CN/projects.png)<br>**项目**：对话、Token、Git 提交时间线 | ![提示词](screenshots/zh-CN/prompts.png)<br>**提示词**：场景模板与历史提示词 |
| ![外观](screenshots/zh-CN/appearance.png)<br>**外观**：主题、动效、密度、语言 | ![原生界面](screenshots/zh-CN/native-ui.png)<br>**原生界面**：Antigravity 窗口内组件 |

## 失重动效

好看只是顺带：每一道光都在替你盯着 Agent。不用切回去翻日志，扫一眼输入框和侧栏，就知道它在做什么、是不是在等你。

![Agent 工作时，输入框和侧栏会话亮起彗星光，输入框下方的粒子球随步骤变形，等待批准时整体转为琥珀色](assets/showcase/zh-CN/running.gif)

- **彗星光**：Agent 工作时，一颗彗星沿输入框边框绕行，侧栏里对应的会话同步亮起，并显示已运行时间和计划进度。光只在边框上和边框外，不会盖住你正在输入的文字。
- **琥珀色就是在等你**：停在需要你批准的一步时，光和计时一起转成琥珀色，边框缓慢呼吸。几个会话同时在跑，哪一个在等你一眼就能看出来。
- **相位粒子球**：输入框下方由 9 个粒子组成的小球，随 Agent 当前这一步变换形态，旁边写着它正在读的文件或正在跑的命令。

<p align="center">
  <img src="assets/showcase/zh-CN/phase-orb.gif" width="600" alt="相位粒子球的九种形态：思考中、读取、搜索、编辑、运行命令、浏览网页、调用 MCP、更新计划、等你批准">
</p>
<p align="center"><sub>九种形态放大 6 倍；每格下方的小球是它在输入框下的实际大小（16 px）。</sub></p>

| ![五套配色](assets/showcase/zh-CN/palettes.gif) | ![额度光环](assets/showcase/zh-CN/quota-halo.gif) |
|---|---|
| **五套配色、三档强度**：星轨、曙光、青岚、素墨，或跟随 Antigravity 的主题色；强度分轻、标准、醒目，速度可在 50%–200% 之间调整。 | **额度光环**：输入框边缘的细线就是所选模型的剩余额度（Agent 工作时让位给彗星光），从顶部正中向两侧缩短；剩一半以下变暖色，快用完时变红。也可以显示两圈：内圈是较短的额度窗口，外圈是较长的。 |

这些动效属于增强模式：打开增强模式后默认全部开启，每一项都能在 设置 → 原生界面 里单独关掉。系统开启「减少动态效果」时彗星不再移动，只留静止的边框色；Antigravity 窗口最小化时动画暂停。

<sub>动图由 ZeroG 自己的窗口内代码实时渲染并录制；背后的 Antigravity 界面是简化示意，会话标题、文件名和命令都是示例。</sub>

## 核心功能

### ZeroG 面板（在 Antigravity 的辅助面板里）

| 页面 | 内容 |
|---|---|
| 控制中心 | 连接状态、账号与套餐、当前模型、运行中的会话、额度剩余与重置倒计时、今日与 7/30 天 Token、缓存命中率、首字延迟与输出速度、用量趋势、活动热力图、模型分布；卡片可排序、隐藏 |
| 用量分析 | 输入 / 输出 / 推理 / 缓存 Token，按小时到年；按模型、会话、项目、账号交叉筛选；逐次调用的请求记录（标出重试、掉缓存、上下文压缩）；内置官方价格的费用估算、16 种币种；CSV / JSON 导出；可选的多设备汇总 |
| 上下文 | 窗口占用、按 Antigravity 官方分类的结构、增长曲线、占用最多的消息、健康度、预计还能聊几轮（附依据） |
| 额度 | 每个额度组各窗口的剩余与重置时间、历史、按最近速度的用完预测、低额度提醒 |
| 会话 | Antigravity 官方搜索 + 本地全文索引、筛选、星标 / 置顶 / 归档、标签与分组、从任意一轮分支、Markdown / JSON 导出、批量管理 |
| 任务中心 | 原生 Agent / 子 Agent 的运行、等待批准、空闲；并行时间线；Agent 自己写的计划；工具调用时间线与失败原因；MCP 与后台任务；确认后用官方接口停止 |
| 账号 | 当前账号、记录过的账号与上次额度读数、备注与分组、健康诊断；**一键切换账号**（Windows；macOS、Linux 为实验性）；通过 Antigravity 官方 CLI `agy` 在后台读取未登录账号的额度（默认关闭）；额度偏低时提示或自动切换到剩余最多的已保存账号；每个账号单独的代理；把登录同步到 SSH 主机 |
| 多开实例 | 并排运行多个 Antigravity 窗口，每个有自己的数据目录（`--user-data-dir`）、名称、启动时打开的文件夹、代理和额外参数；所有实例共用同一个 Google 登录，分开的是项目和设置，不是账号 |
| 项目 | 按工作区汇总对话、Token、估算费用、Git 提交与增删行数、活动时间线 |
| 提示词 | 10 个内置场景模板、自建模板、`{{变量}}`、项目专属模板、历史提示词；只放进输入框，从不替你发送 |
| 更新中心 | 从 GitHub Releases 检查新版本、一键更新、进度、更新历史、回滚 |
| 设置 | 18 种界面语言、主题、动效、密度、托盘 / 菜单栏图标、原生界面、智能体规则、命令行与 MCP、价格与币种、隐私、更新、诊断、设置导入导出与备份 |

全局 `Ctrl/⌘ + K` 打开命令面板。

### Antigravity 窗口里（增强模式）

每一项都能单独开关，出错时自动停用，关掉即还原：

- **输入框信息条**：额度电池和额度卡、上下文提醒；**额度光环**沿输入框边缘显示剩余额度。
- **概览面板分区**：本轮任务、计划与逐步执行轨迹、上下文、子智能体用量。
- **对话统计**：Git 分支与改动、本对话轮数 / Token / 费用 / 速度，速度走势图。
- **每条回复底部统计**：模型、Token、缓存命中、估算费用，每次调用的缓存拆解。
- **侧栏运行状态**与**运行动效**：计时、计划进度、等待批准，彗星与粒子球动效（三档强度、五套配色）。
- **窗口内命令面板**（`Ctrl/⌘ + Shift + K`）、模型菜单额度、标题栏快捷操作与今日用量、窗口标题未读数。
- **导出对话**（Markdown / JSON，可含工具调用与思考过程）、**文件右键菜单**、**长文本粘贴为文件**、本机字体选择器、自定义快捷键、**Antigravity 界面翻译**（12 种语言）与自定义词典。

### 智能体规则（默认关闭）

给 Antigravity 的智能体加两条工作习惯：「阶段汇报」和「高效检索与读取」。按 Antigravity 文档写在 ZeroG 自己插件目录的 `rules/` 里，关掉即删除；不改写 Antigravity 的请求，不影响审批。

### 命令行与 MCP

ZeroG 运行时，终端里的 `zerog` 命令可以查看状态、额度、账号、用量和运行中的任务（`status`、`quota`、`accounts`、`usage`、`tasks`，都可加 `--json`），`zerog switch <账号> --yes` 切换账号；只读的 MCP 服务器 `zerog-mcp` 把同样的数据提供给其他编程 Agent，不能做任何修改。启动器在 `~/.zerog/bin`（由 Antigravity 启动的已安装 ZeroG 写入）；设置 → 智能体 → 命令行与 MCP 显示它们的路径和一段可复制的 MCP 配置。ZeroG 从不修改 Antigravity 或其他程序的 MCP 配置。

## 产品优势

- **只为 Antigravity**：不接其他 Agent 或模型平台，所有数据来自 Antigravity 自己的接口和本机文件。
- **数据可信**：每个数字标明来源——**官方**（语言服务直接返回）、**日志**（本机日志解析）、**估算**（写明依据和范围）。不伪造 Token、额度、费用或进度。
- **本地优先、无遥测**：不上传聊天记录、源码或账号信息。
- **不破坏宿主**：窗口组件出错自动停用；从不修改 Antigravity 的安装目录、`config.json` 或会话，登录只在切换账号时更换（你手动切换，或你开启的自动切换）。
- **安全的自动更新**：只信任官方 GitHub Releases，SHA-256 与 Ed25519 签名校验（没有有效签名的发布不装），装在正在运行的版本旁边，失败自动回滚，从不结束 Antigravity 或正在运行的 Agent。
- **轻量**：后台进程空闲约占单核 0.1%，内存约 60–90 MB；窗口组件每次渲染约 1.6 ms（[实测数据](docs/performance.md)）。
- **18 种语言**：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Italiano、Tiếng Việt、Türkçe、Polski、Čeština、العربية（从右到左排版）、Bahasa Indonesia、ไทย；面板和 Antigravity 窗口里的组件都已翻译，默认跟随系统语言。Antigravity 自身的界面（增强模式）内置 12 种语言的翻译：简体中文、繁體中文、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский、Tiếng Việt、Türkçe、ไทย；Antigravity 每出新版本，新增的界面文字会同步补齐到全部 12 种语言。

## 安装与卸载

除了下面两种方式，还可以用安装包：Windows `…-windows-setup.exe`、macOS `.dmg`、Debian / Ubuntu `.deb`（`sudo apt install` 之后每个用户自己运行 `zerog-agy-install`）、Homebrew cask，或 zip 里双击运行的 `Install ZeroG.cmd` / `Install ZeroG.command`。它们运行同一个安装器，用法和首次打开时的系统提示见 [docs/INSTALL.md](docs/INSTALL.md#packages)。

### 环境要求

> - **Antigravity** 2.38 或更高版本，且至少启动过一次（已验证 2.38.0）。
> - **Windows** 10 / 11（x64）；**macOS** 11+（Apple Silicon、Intel）；**Linux**：Ubuntu 22.04 / 24.04 LTS 在 CI 中测试，其他发行版为实验性；**WSL2**：实验性，ZeroG 装在 Antigravity 实际运行的一侧。
> - **Node.js**：发行包不需要另装——没有 Node.js 22.13+ 时，安装器使用 Antigravity 自带的运行时（只读取，不修改）。从源码构建需要 Node.js 22.13+ 和 pnpm。
> - **不需要** `npm install`（发行包），**不需要**管理员 / root 权限。
> - **网络**：只在下载时需要；ZeroG 本身离线运行，检查更新会访问 `api.github.com`（可关闭）。
> - Linux 解压需要 `unzip`（或任意解压工具）。
>
> 各系统的测试情况见 [系统兼容性](#系统兼容性)。

### 方式一：发给 Agent 自动安装（推荐）

把下面这段话发给 Antigravity 的 Agent（或你用的任何本地编程 Agent）：

```text
请在这台电脑上安装（或更新）ZeroG-AGY-Toolkit（Google Antigravity 的插件）。
严格按照 https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md 执行：
1. 先阅读 ZeroG 的 README 和这份安装指南；
2. 检查操作系统、是否在 WSL 中，以及 Antigravity 的配置目录是否存在；
3. 检查必要依赖（Node.js 可选，Linux 需要 unzip），不要自行安装任何东西；
4. 只从 github.com/swttttt/ZeroG-AGY-Toolkit/releases 获取最新稳定版；
5. 用 SHA256SUMS.txt 校验压缩包的 SHA-256，不一致就停止并告诉我；
6. 先用安装包自带的安装器运行 --doctor（Windows 为 -Doctor），再正式安装；
7. 保留我已有的 ZeroG 设置、账号记录、历史会话和其他插件；
8. 不修改 Antigravity 的程序文件和配置，不关闭或重启 Antigravity 和正在运行的 Agent；
9. 不把下载内容直接管道给 shell 执行，不使用管理员权限；
10. 安装后再运行一次 doctor，检查版本和插件是否加载；
11. 向我汇报：安装的版本、替换掉的版本、备份位置，以及我还需要做的事（例如在 Customizations 里启用插件，或重启 ZeroG 的 Sidecar）。
```

Agent 应遵守的完整规则与每一步的命令见 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)。

### 方式二：命令行安装

**Windows（PowerShell）**：下载最新稳定版、校验 SHA-256、解压并安装：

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

`-ExecutionPolicy Bypass` 只对这一个 PowerShell 进程生效，不修改系统设置。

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

**WSL2**：ZeroG 必须装在 Antigravity 实际运行的一侧。先检查环境，再按提示选择：

```sh
./install.sh --doctor                 # 在解压后的目录里：检查 WSL 和两侧的 Antigravity
./install.sh --target windows         # Antigravity 运行在 Windows 上（项目放在 WSL 里也是这种）
./install.sh --target linux           # Antigravity 运行在这个 WSL 发行版里（WSLg）
```

不带 `--target` 时，安装器发现 Antigravity 只在 Windows 上会说明原因并停止，不会装进 Linux 文件系统；两侧都有时请你选择。

**首次安装后在 Antigravity 里启用**（ZeroG 不会替你改 Antigravity 的设置）：打开 Antigravity → **Customizations**（或打开 `customization://zerog`）→ 开启 **ZeroG-AGY-Toolkit** 插件及其 Sidecar → 在辅助面板里打开 ZeroG。

**覆盖安装**：再次运行安装器即为更新——ZeroG 的设置和记录保留（在 `~/.gemini/antigravity/sidecar_data/zerog`）、Antigravity 的会话和其他插件不受影响、被替换的版本备份到 `~/.zerog/backups`；Antigravity 正在运行时，新版本装在旧版本旁边，只重启 ZeroG 自己的服务，不需要重启 Antigravity。用 `-Doctor` / `--doctor` 验证安装，用 `-Restore` / `--restore` 恢复最近的备份。详见 [docs/INSTALL.md](docs/INSTALL.md)。

### 更新与卸载

**更新**（0.4.0 起）：ZeroG 启动约 90 秒后、之后每小时检查一次官方 GitHub Releases。发现新版本时面板右下角提示「发现新版本」，可以 **立即更新**、**稍后提醒** 或 **查看更新日志**；也可以在 侧栏 → 更新中心 或 设置 → 更新 里手动检查。在 Antigravity 窗口里，新版本还会以按钮出现在标题栏，并自动弹出一次卡片：**立即更新** 一键装好并自动重启 ZeroG 服务，**稍后** 隐藏一天。更新会下载 → 校验 SHA-256 和 Ed25519 签名→ 备份 → 装在正在运行的版本旁边 → 只重启 ZeroG 服务；新版本无法加载、启动后崩溃或自检失败时自动回到上一版本。新版本启动成功后，旧版本会被删除，只在 `~/.zerog/backups` 保留一份完整备份；要手动回到旧版本，重新安装这份备份：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x 没有内置更新，请按上面的方式手动安装一次 0.4.0。更新机制、设置项和失败处理见 [docs/UPDATE.md](docs/UPDATE.md)。

**卸载**（在解压后的发行包目录里运行）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows：保留 ZeroG 的设置与记录
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows：一并删除
```

```sh
./uninstall.sh                     # macOS / Linux：保留 ZeroG 的设置与记录
./uninstall.sh --remove-data       # macOS / Linux：一并删除
./uninstall.sh --target windows    # WSL2：卸载装在 Windows 一侧的 ZeroG
```

卸载会把插件目录移到 `~/.zerog/backups`（可用 `--restore` 恢复）、恢复 ZeroG 改过的 Antigravity 快捷方式（Windows）、删除 ZeroG 创建的启动器（macOS）、删除一键切换保存的登录（Windows 凭据管理器里的 `zerog-agy:*`；macOS 钥匙串和 Linux 密钥环里服务名为 `zerog-agy` 的条目；没有密钥环时的 `~/.zerog/vault`），并关闭托盘图标、删除 `~/.zerog/bin` 里的命令行启动器。**不会触碰** Antigravity 的会话、`config.json`、它自己的登录或其他插件。详见 [docs/UNINSTALL.md](docs/UNINSTALL.md)。

## 系统兼容性

| 系统 | 状态 | 说明 |
|---|---|---|
| Windows 11 x64 | **已验证** | 维护者日常与 Antigravity 2.38.0 一起使用；CI 测试 |
| Windows 10 x64 | **CI** | Windows Server 2022 运行器 |
| macOS 11+ Apple Silicon | **CI** | 安装器、更新器、服务在 CI 中测试；尚未在 Mac 上与 Antigravity 一起实测 |
| macOS 11+ Intel | 实验性 | CI 没有 Intel 运行器 |
| Ubuntu 22.04 / 24.04 x64 | **CI** | 尚未与 Linux 版 Antigravity 一起实测 |
| 其他 Linux、ARM | 实验性 | |
| WSL2 | 实验性 | 场景识别与 `--target` 已实现，尚未在 WSL2 机器上实测 |

**已验证** = 维护者与真实的 Antigravity 一起使用；**CI** = 安装器、应用内更新（端到端）和 ZeroG 服务在 GitHub Actions 的该系统上每次都测试；**实验性** = 已实现、未测试。一键切换账号在 Windows 上已验证，在 macOS 和 Linux 上为实验性（只用模拟环境测试过，尚未与真实的 Antigravity 一起实测）；增强模式在 macOS 上已实现但未实测，在 Linux 上需要手动带参数启动 Antigravity。按功能的完整对照表见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 配置说明

所有设置都在 ZeroG 的 **设置** 页，可以跨分组搜索，导入前会列出将改变的项目，覆盖前自动保留副本（最近 10 份）。

| 设置 | 默认 | 说明 |
|---|---|---|
| 外观 | 跟随系统 | 主题、动效、信息密度、界面语言（默认跟随系统显示语言，ZeroG 没有该语言时用英文） |
| Antigravity 界面翻译 | 开启 | 翻译成 ZeroG 的界面语言（内置 12 种）；和窗口组件一样需要 Antigravity 带调试端口启动，Windows 安装后重启一次即生效 |
| 原生界面（增强模式） | 关闭 | 需要 Antigravity 带 `--remote-debugging-port=0` 启动：一键重启进入、Windows 给快捷方式加参数、macOS 创建「Antigravity (ZeroG)」启动器，或手动启动；每个窗口组件单独开关 |
| 智能体规则 | 关闭 | 阶段汇报、高效检索与读取 |
| 费用估算 | 内置官方价 | 价格口径、自定义价格表、16 种币种与汇率（手填或按需获取欧洲央行参考汇率） |
| 隐私与数据 | 本地 | 本地搜索索引、多设备汇总（默认关闭）、系统通知 |
| 更新 | 自动检查、稳定版、1 小时 | 渠道（稳定版 / 测试版）、间隔、下载前提醒、下载后自动安装（关闭）、失败自动回滚（开启）、更新历史 |
| 诊断 | — | 连接检查、兼容性、性能、导出诊断包（不含对话、提示词、邮箱和凭据） |

数据位置：插件 `~/.gemini/config/plugins/zerog`；ZeroG 的设置与记录 `~/.gemini/antigravity/sidecar_data/zerog`；备份、更新下载与增强模式状态 `~/.zerog`。

## 技术架构

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["语言服务<br>(Connect RPC)"]
    WIN["Antigravity 窗口"]
    SC["Sidecar 宿主"]
  end
  subgraph Z["ZeroG 插件 (zerog)"]
    BOOT["引导程序<br>sidecars/hub/main.mjs"]
    APP["当前版本<br>app/{版本}/server.mjs"]
    UI["ZeroG 面板<br>React 19"]
    NAT["窗口组件<br>(增强模式)"]
    UPD["更新器"]
  end
  GH["GitHub Releases"]
  SC -->|启动| BOOT -->|active.json| APP
  APP -->|只读查询| LS
  APP --> UI
  APP -->|CDP 回环端口| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|新版本槽 + 重启 Sidecar| SC
```

- **服务端**：TypeScript、Node.js 22.13+（由 Antigravity 自带的运行时启动），只监听 `127.0.0.1`，每个请求都要宿主下发的令牌；宿主数据经 zod 宽松模式校验，兼容性问题会在诊断页标出。
- **界面**：React 19、Vite、纯 SVG 图表、设计令牌、18 种语言（类型检查保证每种语言键完全一致）。
- **增强模式**：通过 Antigravity 自己的调试端口，在隔离环境（isolated world）里放入组件；界面元素选择器集中在 `src/shared/host-anchors.ts`。
- **版本槽**：每个版本装在 `sidecars/hub/app/<版本>/`，引导程序按 `active.json` 启动；新版本先处于观察期，确认健康后才转正，否则自动退回。
- **平台适配层**（`src/platform/`）：系统识别、路径、空间、ZeroG 服务重启集中在一处。

目录：`src/host`（宿主适配）· `src/core`（用量、上下文、额度、项目）· `src/agents`（任务中心）· `src/native`（增强模式）· `src/update`（更新器）· `src/platform`（平台适配）· `src/installer`（安装器）· `src/server`（HTTP 服务与存储）· `ui/src`（界面）· `tests`（vitest）。

## 隐私与安全

- 默认只在本机运行，**没有遥测**；不上传聊天记录、源码或账号信息。
- ZeroG 自己只有两种联网：检查更新（GitHub 公开的发布列表与发布文件，可关闭）；以及你主动获取汇率时访问 `api.frankfurter.dev`（只带币种代码）。另有两种由其他程序完成，只在你开启时发生：打开后台读取后，Antigravity 的官方 CLI `agy` 以 Antigravity 自己的客户端身份向 Google 读取其他账号的额度；同步 SSH 登录时，你自己的 `ssh` 连接你指定的主机。
- 更新只来自本仓库的 GitHub Releases：校验 SHA-256 和 Ed25519 签名（没有有效签名的发布一律不装）、拒绝降级、严格解压（防路径穿越、符号链接、压缩炸弹）、装在独立版本目录、不执行包里的任何脚本、失败自动回滚。
- ZeroG 自己的服务只监听 `127.0.0.1`，插件模式下每个请求都要宿主令牌或本机令牌（见下）；日志写入前屏蔽令牌、密钥和邮箱；文件原子写入，权限 0600。
- 对 Antigravity 默认只读；会写的只有你确认过的操作（停止 Agent、星标 / 归档 / 分支、插入提示词、增强模式、切换账号、智能体规则）和你开启的自动切换。ZeroG 从不替你批准任何操作。
- 一键切换保存的登录只放在系统的凭据存储里（Windows 凭据管理器、macOS 登录钥匙串、Linux 的 Secret Service）；Linux 上没有密钥环时，存成只有你能读的文件（`~/.zerog/vault`）。后台读取时，`agy` 运行在一个只放了该账号登录的临时目录里，用完即删；ZeroG 不持有 OAuth 密钥，也不自己联系 Google。
- 命令行、MCP 服务器和托盘图标用 `~/.zerog/endpoint.json` 里的本机令牌连接 `127.0.0.1` 上的 ZeroG；这个文件只有你能读，每次启动重新生成，退出时删除。能读到它的本机程序可以调用 ZeroG 的全部接口，包括切换账号；其中只有 MCP 服务器是只读的。
- 同步 SSH 登录用你自己的 `ssh`，只用密钥或 ssh-agent（从不询问密码，拒绝未知的主机密钥）；登录只经 ssh 的标准输入传送，不出现在本机或远端的命令行上。每个操作都要确认；本机日志 `~/.zerog/ssh-sync.json` 不含登录内容。
- 增强模式的调试端口只监听本机，网页无法连接；但本机其他程序可以连接，请只在信任本机软件时开启。

完整审计见 [docs/security.md](docs/security.md)，漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## FAQ

**ZeroG 是 Google 官方产品吗？**
不是。ZeroG 是独立的开源项目，与 Google 没有隶属或背书关系。

**会上传我的数据吗？**
不会。没有遥测，没有服务器。ZeroG 自己的网络请求只有检查更新（可关闭）和你主动获取汇率；你打开后台读取时，`agy` 以 Antigravity 自己的客户端身份联系 Google，同步 SSH 登录时只连接你指定的主机。

**会修改 Antigravity 吗？**
不修改它的安装目录、`config.json` 或会话；它的登录只在你切换账号（或开启自动切换）时更换。窗口组件只在增强模式下注入页面，关掉即还原。

**更新时需要重启 Antigravity 吗？**
不需要。ZeroG 只请 Antigravity 重启 ZeroG 自己的 Sidecar；Antigravity 窗口和正在运行的 Agent 不受影响。

**从 0.3.x 怎么升级？**
0.3.x 没有内置更新：按 [命令行安装](#方式二命令行安装) 装一次 0.4.0，之后的版本会在应用内提示。

**macOS / Linux 能用吗？**
可以安装和使用，安装器与更新器在 CI 中测试；但还没有在这些系统上与真实的 Antigravity 一起实测，一键切换账号在这两个系统上是实验性的。请参考 [兼容性](docs/COMPATIBILITY.md) 并欢迎反馈。

**费用为什么标着「估算」？**
Antigravity 不返回费用。ZeroG 用官方公布的价格和实际 Token 数计算，并写明价格来源与口径。

**出问题怎么办？**
先看 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)；再到 [Issues](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) 选对应模板反馈，附上 设置 → 诊断 → 导出诊断包。

## Roadmap

下一步：在 macOS 与 Linux 上与 Antigravity 实测（包括一键切换账号）并升级为「已验证」、跟进 Antigravity 新版本。考虑中：网络中心、自动化规则、更多外观预设。完整内容见 [ROADMAP.md](ROADMAP.md)。

## Contributing

欢迎贡献！开始之前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [行为准则](CODE_OF_CONDUCT.md)。

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + 界面 127.0.0.1:47811（只读连接本机的 Antigravity）
pnpm check    # lint + 类型检查 + 测试 + 构建 + 冒烟测试
pnpm e2e      # 端到端更新测试
```

## License

[MIT](LICENSE) © ZeroG-AGY-Toolkit contributors

## Acknowledgements

- [Google Antigravity](https://antigravity.google/)——ZeroG 增强的对象。Google 和 Antigravity 是 Google LLC 的商标；ZeroG 与 Google 没有隶属关系。
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools)——README 与安装说明的组织方式参考了它的结构（未使用其代码、命令或素材）。
- 开源依赖：[React](https://react.dev/)、[Vite](https://vite.dev/)、[esbuild](https://esbuild.github.io/)、[zod](https://zod.dev/)、[Lucide](https://lucide.dev/)、[Vitest](https://vitest.dev/)、[TypeScript](https://www.typescriptlang.org/)、[pnpm](https://pnpm.io/)。
- 徽章由 [Shields.io](https://shields.io/) 提供；行为准则参考 [Contributor Covenant](https://www.contributor-covenant.org/)。
