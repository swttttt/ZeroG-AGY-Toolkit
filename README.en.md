[简体中文](README.md) | **English** | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
A local-first enhancement toolkit built for <b>Google Antigravity</b>.<br>
Quota & cost analytics · Zero-G effects and window enhancements · one-click account switching · standalone proxy without TUN · Antigravity's interface in 12 languages · optional AI helpers
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#why-zerog"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 interface languages"></a>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#zero-g-effects">Zero-G effects</a> ·
  <a href="#install-and-uninstall">Install</a> ·
  <a href="#privacy-and-security">Privacy & security</a> ·
  <a href="docs/COMPATIBILITY.md">Compatibility</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## Highlights

- **Quota and cost, end to end**: quota, tokens, cache, context, first-token latency and cost estimates in one panel, every figure labelled with its source (Official / Log / Estimate); calls of subagents, the `agy` CLI and safety prechecks count too.
- **Part of Antigravity itself**: open ZeroG from Antigravity's left sidebar; in enhanced mode the quota halo, the overview panel and the figures under every reply appear right in Antigravity's window, and Antigravity's own interface can be translated into 12 languages.
- **Zero-G effects**: comet light, amber waiting, the phase orb — one glance tells you what the agent is doing and whether it is waiting for you.
- **Accounts and instances**: one-click account switching, background quota readings of the other accounts, a suggestion or an automatic switch when quota runs low; several Antigravity instances; sign-in sync to SSH hosts and WSL2.
- **Standalone proxy without TUN**: all of Antigravity through an HTTP / HTTPS / SOCKS5 proxy, credentials through a local relay instead of the command line; port detection, connection test, forced HTTP/1.1.
- **Optional AI helpers (off by default)**: with your own model provider, translate thinking and sidebar titles, complete with `Tab`, enhance prompts, or hand a task to the Codex CLI / Claude Code CLI on your machine; keys stay on this computer.

## Screenshots

Every screenshot shows the real ZeroG with real Antigravity data; accounts, projects, conversation titles, paths and commit messages are blurred.

![Control Center](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Usage](screenshots/en/usage.png)<br>**Usage**: tokens, cache, latency and cost estimates | ![Quota](screenshots/en/quota.png)<br>**Quota**: what is left, pace, run-out forecast |
| ![Accounts](screenshots/en/accounts.png)<br>**Accounts**: plan, health check, one-click switching | ![Native UI](screenshots/en/native-ui.png)<br>**Native UI**: components in Antigravity's window |

<details>
<summary>Show the other 6 pages</summary>

| | |
|---|---|
| ![Context](screenshots/en/context.png)<br>**Context**: window structure, growth and health | ![Sessions](screenshots/en/sessions.png)<br>**Sessions**: search, organise, branch and export |
| ![Tasks](screenshots/en/tasks.png)<br>**Task center**: native agents, plans and tool calls | ![Projects](screenshots/en/projects.png)<br>**Projects**: conversations, tokens, Git commit timeline |
| ![Prompts](screenshots/en/prompts.png)<br>**Prompts**: scenario templates and prompt history | ![Appearance](screenshots/en/appearance.png)<br>**Appearance**: theme, motion, density, language |

</details>

## Zero-G effects

Looking good is a side effect: every light is there to watch the agent for you. No switching back to read the log; one glance at the input box and the sidebar tells you what it is doing and whether it is waiting for you.

![While the agent works, a comet runs around the input box and its sidebar row, the orb under the input box changes shape with each step, and everything turns amber when it waits for approval](assets/showcase/en/running.gif)

- **Comet light**: While the agent works, a comet travels along the input box’s border and the conversation’s row in the sidebar lights up with it, showing how long the run has taken and how far through its plan it is. The light stays on and just outside the border, never over what you type.
- **Amber means it’s your turn**: When the agent stops at a step that needs your approval, the light and the timer turn amber and the border slowly breathes. With several conversations running, the one waiting for you stands out at a glance.
- **Phase orb**: Nine particles under the input box that take a different shape for each kind of step, next to the file being read or the command being run.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="The phase orb’s nine shapes: thinking, reading, searching, editing, running a command, browsing, calling MCP, updating the plan, waiting for you">
</p>
<p align="center"><sub>The nine shapes at 6× size; the small orb under each is its real size under the input box (16 px).</sub></p>

| ![Five palettes](assets/showcase/en/palettes.gif) | ![Quota halo](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Five palettes, three strengths**: Orbit, Dawn, Lagoon, Ink, or Antigravity’s own theme accent; Light, Standard or Bold, at 50–200% speed. | **Quota halo**: The thin line along the input box is what is left of the selected model’s quota (it steps aside for the comet while the agent works). It shrinks from the top centre down both sides, turns warm below half and red when nearly gone. It can also show two rings: the shorter quota window inside, the longer one outside. |

These effects are part of enhanced mode: once enhanced mode is on they are all on, and each one can be turned off on its own in Settings → Native UI. With reduced motion set in your system, the comet stops and the border keeps a still tint; while Antigravity’s window is minimised the animation pauses.

<sub>The GIFs are recordings of ZeroG’s own in-window code rendering live; the Antigravity window around it is a simplified stand-in, and the conversation titles, files and commands are examples.</sub>

## Features

### The ZeroG panel (Antigravity's left sidebar or auxiliary pane)

ZeroG has its own entry in Antigravity's left sidebar (the plugin's own MCP App, `zerog_panel`): one click opens it as a full page inside Antigravity. The auxiliary pane works as before.

| Page | What it shows |
|---|---|
| Control Center | Connection, account and plan, current model, running sessions, quota left and reset countdowns, tokens today and over 7/30 days, cache hit rate, first-token latency and output speed, usage trend, activity heatmap, model mix; cards can be reordered and hidden |
| Usage | Input / output / reasoning / cache tokens, hourly to yearly; cross-filters by model, session, project and account; a per-call request list (retries, cache drops and compactions marked); subagents (still counted after Antigravity unloads them), `agy` CLI and safety-precheck calls; cost estimates from built-in official prices in 16 currencies; CSV / JSON export; optional usage across devices and from SSH hosts |
| Context | Window use, structure by Antigravity's own categories, growth curve, heaviest messages, health, turns left (with its basis) |
| Quota | Every window of every quota group with time to reset, history, run-out forecast from recent pace, low-quota alerts |
| Sessions | Antigravity's official search plus a local full-text index, filters, star / pin / archive, tags and groups, branch from any turn, Markdown / JSON export, bulk actions |
| Task center | Native agents and subagents running, waiting for approval or idle; parallel timeline; the plan the agent wrote; tool-call timeline and failure reasons; MCP and background tasks; stop through the official API after confirmation |
| Accounts | Current account, accounts seen before with their last quota reading, notes and groups, health check; **one-click account switching** (Windows; experimental on macOS and Linux); background quota readings of the accounts that are not signed in, through the desktop service (with `agy` as a fallback) (off by default); when the signed-in account runs low, a suggestion or an automatic switch to the saved account with the most left; a proxy per account; sign-in sync to SSH hosts |
| Instances | Several Antigravity windows side by side, each with its own data folder (`--user-data-dir`), name, folder to open, proxy and extra arguments; all instances share one Google sign-in, so they separate projects and settings, not accounts |
| Projects | Per workspace: conversations, tokens, estimated cost, Git commits and line counts, activity timeline |
| Prompts | 10 built-in scenario templates, your own templates, `{{variables}}`, per-project templates, prompt history; inserted into the input box, never sent for you |
| Update center | Checks GitHub Releases for new versions, one-click update, progress, update history; automatic rollback when a new version fails to start, `--restore` to go back by hand |
| Settings | 18 interface languages, theme, motion, density, tray / menu bar icon, native UI, network & proxy, AI & external models, agent rules, command line & MCP, prices and currencies, privacy and devices (SSH hosts, WSL2), updates, diagnostics (with the compatibility check), settings import / export and copies |

`Ctrl/⌘ + K` opens the command palette anywhere.

### Inside Antigravity's window (enhanced mode)

Every item has its own switch, turns itself off on errors and disappears when switched off:

- **Input box and quota**: quota battery and quota card, the **quota halo**, a 7-day even-pace reference and Gemini's two quota windows, quota in the model menu; context warnings with an optional context target (256K / 500K / 1M), an alert when streaming stalls.
- **Overview and conversation**: the overview panel (current task, the plan and a step-by-step trail, context, subagent usage; can stay pinned in narrow windows); conversation stats (Git branch and changes, turns / tokens / cost / speed chart); model, tokens, cache hits, estimated cost and the cache breakdown of each call under every reply; thinking blocks expanded and finished MCP cards collapsed automatically.
- **Sidebar**: run status and animations (timer, plan progress, waiting for approval), creation dates before titles, a pinned group of running tasks, how many rows each project shows, unread count in the window title; drop a folder on the sidebar to start a project.
- **Editing and files**: edit a message in place (branching from that step); large dropped or pasted files become native file references, long pastes become files; a hover toolbar on file pills and `file://` links (preview, open in the default app, reveal in the file manager, copy the path, insert into the input box); offline previews of `.xlsx` / `.csv` / `.tsv` / `.docx` and sandboxed local `.html`; a file context menu.
- **Search and Git**: local full-text hits inside Antigravity's own search box; search and switch Git branches.
- **Look and controls**: theme presets (`native` / `oled` / `grayscale` / `nord` / `warm`) with your own accent colour, radius and CSS; local font picker; in-window command palette (`Ctrl/⌘ + Shift + K`), title-bar quick actions and today's usage, custom shortcuts; conversation export (Markdown / JSON, with tool calls and thinking if you like).
- **Antigravity's interface in 12 languages**: menus, settings, dialogs, approvals, quota and plan pages, with local times and dates and a custom dictionary; conversations, code, file names and your own titles stay as they are.

### Network & proxy (no TUN)

Settings → Network & proxy: route all of Antigravity through an HTTP, HTTPS, SOCKS5 or SOCKS5h proxy without turning on a system-wide TUN. A proxy with a user name and password goes through a relay ZeroG runs on `127.0.0.1`, so the credentials never appear in launch flags, shortcuts, logs, exports or sync. Detect common local proxy ports, test the connection live, and force HTTP/1.1 (`--disable-http2` + `GODEBUG=http2client=0`) to avoid HTTP/2 stalls behind some proxies; then relaunch Antigravity through the proxy in one click or write it into the desktop launcher. Every account and every instance can also have its own proxy.

### AI helpers and external subagents (off by default)

Settings → AI & external models: connect your own model provider (OpenAI Chat, OpenAI Responses, Anthropic, Gemini, or a compatible gateway URL), then turn on what you want: translation of thinking, translation of foreign sidebar titles (restored when switched off), `Tab` completion in the input box, a prompt-enhancement button; or hand a standalone task to the Codex CLI, Claude Code CLI or a custom model installed on your machine. API keys stay on this computer, masked in the interface and kept out of logs, exports and cross-device sync. Nothing is sent until you configure it; ZeroG's analytics and enhancements never depend on these features.

### Agent rules (off by default)

Two working habits for Antigravity's agents: "progress updates" and "efficient search and reading". Written, as Antigravity's documentation describes, into `rules/` in ZeroG's own plugin folder and deleted when switched off; Antigravity's requests and approvals are untouched.

### Command line & MCP

While ZeroG runs, the `zerog` command in a terminal shows status, quota, accounts, usage and running tasks (`status`, `quota`, `accounts`, `usage`, `tasks`, each with `--json`), and `zerog switch <account> --yes` switches accounts; the read-only MCP server `zerog-mcp` gives other coding agents the same data and cannot change anything. The launchers are in `~/.zerog/bin` (written by the installed ZeroG when Antigravity starts it); Settings → Agent → Command line & MCP shows their paths and an MCP configuration to copy. The left-sidebar entry is an MCP App that ships with the ZeroG plugin, declared in the plugin's own `mcp_config.json`; ZeroG never edits the MCP configuration of Antigravity or any other program.

### Extensions

Other plugins can live alongside ZeroG by following the [extension contract](docs/EXTENSIONS.en.md): mark your own nodes with `[data-zg-ext-root]` and ZeroG never translates or redraws them; use the `--zg-*` theme variables to follow ZeroG's theme presets. The registry is [plugins/registry.json](plugins/registry.json).

## Why ZeroG

- **Built for Antigravity**: the core analytics and enhancements serve Antigravity only, with every figure from its own API and local files; no general multi-IDE control panel. The optional AI helpers and external subagents are off by default and only work once you configure them.
- **Data you can trust**: each number says where it comes from — **Official** (returned by the language server), **Log** (parsed from local logs), **Estimate** (with its basis and range). No invented tokens, quota, costs or progress.
- **Local first, no telemetry**: no chat history, source code or account data leaves your computer.
- **Never breaks the host**: window components switch themselves off on errors; Antigravity's install folder, `config.json` and conversations are never modified, and its sign-in changes only when accounts are switched (by you, or by automatic switching you turned on).
- **Keeps up with Antigravity**: after Antigravity updates, ZeroG runs a read-only compatibility check (Settings → Diagnostics → Compatibility); account switching waits on a version not yet verified, and components whose window parts are gone turn themselves off.
- **Safe automatic updates**: only the official GitHub Releases, SHA-256 and Ed25519 signature verification (a release without a valid signature is never installed), installed next to the running version, automatic rollback on failure, never closes Antigravity or a running agent.
- **Light**: the background service uses about 0.1 % of one core when idle and 60–90 MB of memory; window components render in about 1.6 ms ([measurements](docs/performance.md)).
- **18 languages**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (right-to-left layout), Bahasa Indonesia, ไทย — in the panel and in ZeroG's components in Antigravity's window, following the system language by default. Antigravity's own interface (enhanced mode) has a built-in translation into 12 languages: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; new interface text from every Antigravity version is added to all 12.

## Install and uninstall

### Requirements

> - **Antigravity** 2.38 or later, started at least once. The maintainers use 2.38.0 day to day. Versions 2.39.0, 2.40.0, 2.40.1 and 2.41.1 passed compatibility scans and fixture replay on Windows 11.
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS tested in CI, other distributions experimental; **WSL2**: experimental, ZeroG goes on the side where Antigravity runs.
> - **Node.js**: not needed for the release package — without Node.js 22.13+, the installer uses the runtime that ships with Antigravity (read only, never changed). Building from source needs Node.js 22.13+ and pnpm.
> - **No** `npm install`, **no** administrator / root rights (only the `apt install` step of the `.deb` needs `sudo`).
> - **Network**: only to download; ZeroG itself runs offline, its update check contacts `api.github.com` (can be turned off), and everything else is opt-in — see [Privacy and security](#privacy-and-security).
>
> How well each system is tested: [Compatibility](#compatibility).

### Option 1: download a package (simplest)

Download the file for your system from the [latest release](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest):

| System | File | How |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Double-click it |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Open it, double-click `Install ZeroG.command` |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`, then each user runs `zerog-agy-install` |
| Other Linux, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Unpack it and run `./install.sh` (see option 3) |

They all run the same installer and are listed in the release's signed `SHA256SUMS.txt`. The packages carry no Authenticode or Apple signature, so Windows SmartScreen or macOS Gatekeeper asks you to confirm on first start; what to click: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Option 2: let your agent install it

Send this to Antigravity's agent (or any local coding agent you use):

```text
Install (or update) ZeroG-AGY-Toolkit, the Google Antigravity plugin, on this computer.
Follow https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md exactly:
1. Read the ZeroG README and that guide first.
2. Check the operating system, whether this is WSL, and whether Antigravity's profile folder exists.
3. Check the dependencies (Node.js is optional, Linux needs unzip); do not install anything yourself.
4. Get the latest stable release only from github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Verify the zip's SHA-256 against SHA256SUMS.txt; on a mismatch stop and tell me.
6. Run the package's own installer with --doctor (-Doctor on Windows) first, then install.
7. Keep my ZeroG settings, account records, conversation history and other plugins.
8. Do not modify Antigravity's program files or settings; do not close or restart Antigravity or running agents.
9. Never pipe a download into a shell; never use administrator rights.
10. Run the doctor again afterwards to check the version and that the plugin loads.
11. Report the installed version, the version it replaced, where the backup is, and anything I still need to do (enable the plugin in Customizations, or restart the ZeroG sidecar).
```

The full rules for the agent and the command for every step: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Option 3: command line

Download the latest stable release, verify its SHA-256, unpack and install. Open your system:

<details>
<summary><b>Windows (PowerShell)</b></summary>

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

`-ExecutionPolicy Bypass` applies to that one PowerShell process only; no system setting changes.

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

ZeroG must be installed on the side where Antigravity runs. Check first, then choose:

```sh
./install.sh --doctor                 # in the unpacked folder: checks WSL and Antigravity on both sides
./install.sh --target windows         # Antigravity runs on Windows (also when your projects live in WSL)
./install.sh --target linux           # Antigravity runs inside this WSL distribution (WSLg)
```

Without `--target`, the installer explains and stops when Antigravity is only on Windows, instead of installing into the Linux file system; when it is on both sides, it asks you to choose.

</details>

**After the first install, enable it in Antigravity** (ZeroG never changes Antigravity's settings for you): Antigravity → **Customizations** (or open `customization://zerog`) → turn on the **ZeroG-AGY-Toolkit** plugin and its sidecar → open ZeroG from its left-sidebar entry or the auxiliary pane.

**Installing over an existing version** is an update: ZeroG's settings and records are kept (in `~/.gemini/antigravity/sidecar_data/zerog`), Antigravity's conversations and other plugins are not touched, and the replaced version is backed up to `~/.zerog/backups`. While Antigravity runs, the new version is installed next to the old one and only ZeroG's own service restarts — no Antigravity restart needed. Check the installation with `-Doctor` / `--doctor`; put the newest backup back with `-Restore` / `--restore`. Details: [docs/INSTALL.md](docs/INSTALL.md).

### Update and uninstall

**Updates** (from 0.4.0): about 90 seconds after it starts and then every hour, ZeroG checks the official GitHub Releases. A new version shows "New version" at the bottom right of the panel with **Update now**, **Remind me later** and **View changelog**; you can also check by hand in the sidebar → Update center or Settings → Updates. In Antigravity's window a new version appears as a button in the title bar, with an update card that opens once by itself: both versions, the release date, what is new in your interface language, whether the package is signed and its size. After **Update now** the card shows overall progress and the four steps (download, verify, install, restart) and the title-bar button a progress ring; **Later** hides it for a day, **Skip this version** stops offering that version. An update downloads → verifies SHA-256 and the Ed25519 signature → backs up → installs next to the running version → restarts only the ZeroG service. If the new version cannot load, crashes on startup or fails its own checks, the previous version comes back automatically. The previous version is kept until the next update has confirmed itself, and Settings → Updates → **Roll back to v…** switches back to it (your data stays as it is). The full backup in `~/.zerog/backups` is kept too; to reinstall it:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x has no built-in updater: install 0.4.0 once as above. How updates work, every setting and what happens on failure: [docs/UPDATE.md](docs/UPDATE.md).

**Uninstall** (run in the unpacked release folder):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: keep ZeroG's settings and records
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: delete them too
```

```sh
./uninstall.sh                     # macOS / Linux: keep ZeroG's settings and records
./uninstall.sh --remove-data       # macOS / Linux: delete them too
./uninstall.sh --target windows    # WSL2: remove the copy installed on the Windows side
```

Uninstalling moves the plugin folder to `~/.zerog/backups` (bring it back with `--restore`), restores Antigravity shortcuts ZeroG changed (Windows), removes the launcher ZeroG created (macOS) and deletes the sign-ins saved for one-click switching (`zerog-agy:*` in the Windows Credential Manager; entries of the service `zerog-agy` in the macOS Keychain or the Linux keyring; `~/.zerog/vault` where there is no keyring); it also closes the tray icon and removes the command-line launchers in `~/.zerog/bin`. It **never touches** Antigravity's conversations, `config.json`, its own sign-in or other plugins. With Homebrew: `brew uninstall --cask zerog-agy-toolkit`; with the `.deb`, each user first runs `zerog-agy-uninstall`. Details: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Compatibility

| System | Status | Notes |
|---|---|---|
| Windows 11 x64 | **Verified** | Used day to day by the maintainers with Antigravity 2.38.0; CI-tested |
| Windows 10 x64 | **CI** | Windows Server 2022 runner |
| macOS 11+ Apple Silicon | **CI** | Installer, updater and service tested in CI; not yet run with Antigravity on a Mac |
| macOS 11+ Intel | Experimental | No Intel runner in CI |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Not yet run with Antigravity for Linux |
| Other Linux, ARM | Experimental | |
| WSL2 | Experimental | Scenario detection and `--target` implemented, not yet tested on a WSL2 machine |

**Verified** = used by the maintainers with a real Antigravity; **CI** = the installer, in-app updates (end to end) and the ZeroG service are tested on that system in GitHub Actions on every change; **Experimental** = implemented, untested. One-click account switching is verified on Windows and experimental on macOS and Linux (tested with stand-ins, not yet with a real Antigravity there); enhanced mode has a one-click restart, the "Antigravity (ZeroG)" launcher and an optional cold-start relaunch on macOS, and a one-click restart and an XDG `.desktop` launcher on Linux — neither yet run with a real Antigravity. The full feature-by-system table: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Configuration

Everything is on ZeroG's **Settings** page: searchable across sections; an import lists what it will change; a copy is kept before anything is overwritten (the last 10).

| Setting | Default | |
|---|---|---|
| Appearance | Follow system | Theme, motion, density, interface language (follows the system's display language by default; English when ZeroG does not have it) |
| Antigravity interface translation | On | Into ZeroG's interface language (12 built in); like the window components it needs Antigravity started with the debug port; on Windows one restart after installing |
| Native UI (enhanced mode) | Off | Needs Antigravity started with `--remote-debugging-port=0`: one-click restart, the shortcut parameter (Windows), the "Antigravity (ZeroG)" launcher or the cold-start relaunch (off) on macOS, a `.desktop` launcher on Linux, or by hand; one switch per window component, theme presets and custom CSS |
| Network & proxy | Off | Standalone proxy (http / https / socks5 / socks5h, credentials allowed), local port detection, connection test, forced HTTP/1.1, relaunch through the proxy or write it into the launcher |
| AI & external models | Off | Your own model providers and keys (kept on this computer), thinking translation, title translation, `Tab` completion, prompt enhancement, external subagents |
| Agent rules | Off | Progress updates, efficient search and reading |
| Cost estimates | Built-in official prices | Price basis, your own price table, 16 currencies and rates (typed in, or ECB reference rates on request) |
| Privacy and data | Local | Local search index, usage across devices and settings sync (off), `agy` CLI and safety-precheck usage, usage from SSH hosts (no ZeroG needed there), WSL2 sign-in sync |
| Updates | Automatic, Stable, 1 hour | Channel (Stable / Beta), interval, ask before downloading, install after download (off), roll back on failure (on), update history |
| Diagnostics | — | Connection checks, compatibility check, performance, diagnostics export (no conversations, prompts, e-mail addresses or credentials) |

Where things live: the plugin in `~/.gemini/config/plugins/zerog`; ZeroG's settings and records in `~/.gemini/antigravity/sidecar_data/zerog`; backups, update downloads and enhanced-mode state in `~/.zerog`.

## Architecture

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Language server<br>(Connect RPC)"]
    WIN["Antigravity window"]
    SC["Sidecar host"]
  end
  subgraph Z["ZeroG plugin (zerog)"]
    BOOT["Boot loader<br>sidecars/hub/main.mjs"]
    APP["Active version<br>app/{version}/server.mjs"]
    UI["ZeroG panel<br>React 19"]
    MCPAPP["Left-sidebar entry<br>MCP App"]
    NAT["Window components<br>(enhanced mode)"]
    UPD["Updater"]
  end
  GH["GitHub Releases"]
  SC -->|starts| BOOT -->|active.json| APP
  APP -->|read-only queries| LS
  APP --> UI
  MCPAPP -->|local token| APP
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|new version slot + sidecar restart| SC
```

- **Service**: TypeScript on Node.js 22.13+ (started with Antigravity's bundled runtime), listening on `127.0.0.1` only, every request carrying the host's token; host data checked with lenient zod schemas, with API changes flagged on the diagnostics page.
- **Interface**: React 19, Vite, plain SVG charts, design tokens, 18 languages (the type check keeps every language's keys identical).
- **Enhanced mode**: components placed through Antigravity's own debugging port in an isolated world; the selectors for Antigravity's interface live in `src/shared/host-anchors.ts`.
- **Version slots**: each version lives in `sidecars/hub/app/<version>/` and the boot loader starts the one named in `active.json`; a new version is on probation until it confirms itself, otherwise the previous one comes back.
- **Platform adapter** (`src/platform/`): system detection, paths, free space and restarting the ZeroG service in one place.

Layout: `src/host` (host adapter) · `src/core` (usage, context, quota, projects) · `src/agents` (task center) · `src/native` (enhanced mode) · `src/update` (updater) · `src/platform` (platform adapter) · `src/installer` (installer) · `src/server` (HTTP service and storage) · `src/cli` (command line, MCP and MCP App) · `ui/src` (interface) · `tests` (vitest).

## Privacy and security

- Runs on your computer only, **no telemetry**; no chat history, source code or account data is uploaded.
- Only one kind of network access is on by default: update checks (GitHub's public release list and release files; can be turned off). Everything else happens only when you turn it on or click it: `api.frankfurter.dev` when you ask for exchange rates (currency codes only); once you configure a model provider and turn on an AI feature, the text it works on goes to the endpoint you entered; the proxy connection test; external subagents, where your own Codex CLI / Claude Code CLI goes online itself; background readings, where the desktop service (with `agy` as a fallback) reads other accounts' quota as Antigravity's own client; SSH sign-in sync, remote reading and settings sync, where your own `ssh` connects to the host you named.
- Updates come only from this repository's GitHub Releases: SHA-256 and the Ed25519 signature verified (a release without a valid signature is never installed), downgrades refused, unpacked strictly (no path traversal, links or compression bombs), installed into their own version folder, no script from a package ever run, automatic rollback on failure.
- ZeroG's own service listens on `127.0.0.1` only and requires the host's token or the local token (below) for every request in plugin mode; logs are redacted (tokens, keys, e-mail addresses); files are written atomically with mode 0600. API keys and proxy credentials stay on this computer, out of logs, exports, diagnostics and cross-device sync.
- Read-only towards Antigravity by default; it writes only on actions you confirm (stop an agent, star / archive / branch, insert a prompt, enhanced mode, switch accounts, agent rules) and for automatic switching you turned on. ZeroG never approves anything on your behalf.
- Sign-ins saved for one-click switching stay in the system's credential store (Windows Credential Manager, the macOS login Keychain, the Linux Secret Service); on Linux without a keyring they are files only you can read (`~/.zerog/vault`). For background readings, the desktop service or `agy` runs in a temporary folder that holds only that account's sign-in and is deleted afterwards; ZeroG holds no OAuth secret and does not contact Google itself.
- The command line, the MCP server, the left-sidebar entry and the tray icon reach ZeroG on `127.0.0.1` with the local token in `~/.zerog/endpoint.json`: only you can read the file, it is new on every start and removed on exit. A program on this computer that can read it can call every API route of ZeroG, including switching accounts; only the MCP server is read-only.
- Sign-in sync to SSH hosts and WSL2 travels only on standard input, never on a command line here or there; SSH uses keys or ssh-agent only (never a password prompt; unknown host keys are refused). Every action needs a confirmation; the local log `~/.zerog/ssh-sync.json` never holds the sign-in.
- Enhanced mode's debugging port listens locally only and web pages cannot connect to it, but other programs on the computer can; turn it on only if you trust the software on your computer. On Windows, when the interface language has a built-in translation, Antigravity interface translation (on by default) adds this port to Antigravity's shortcuts by itself; if you do not want that, turn the translation off in Settings → Native UI.

The full audit: [docs/security.en.md](docs/security.en.md). Reporting a vulnerability: [SECURITY.md](SECURITY.md).

## FAQ

**Is ZeroG an official Google product?**
No. ZeroG is an independent open-source project, not affiliated with or endorsed by Google.

**Does it upload my data?**
No. No telemetry, no servers. By default it only checks for updates (can be turned off); exchange rates, AI helpers, the proxy test, Antigravity background readings and SSH sync go online only when you turn them on or click them, and AI requests go only to the model provider you configured.

**Does it modify Antigravity?**
It never changes Antigravity's install folder, `config.json` or conversations; its sign-in changes only when you switch accounts (or turned on automatic switching). Window components are added to the page only in enhanced mode and disappear when switched off.

**How do I refresh another account’s quota?**
Save the sign-in and click the refresh button on that account’s row. Single, bulk and scheduled checks use the service bundled with Antigravity Desktop. No account switch or separate CLI installation is needed. If the desktop service is unavailable, ZeroG can use [Google’s Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) (agy 1.5.22 or later). If a sign-in has expired, sign in again and save it.

**Does an update restart Antigravity?**
No. ZeroG asks Antigravity to restart only ZeroG's own sidecar; Antigravity's window and running agents are not affected.

**How do I upgrade from 0.3.x?**
0.3.x has no built-in updater: install a current version once with a [package](#option-1-download-a-package-simplest) or the [command line](#option-3-command-line); later versions are offered in the app.

**Does it work on macOS and Linux?**
It installs and runs there, the installer and updater are tested in CI, and enhanced mode is one click away on both; but it has not yet been used with a real Antigravity on those systems, and one-click account switching is experimental there. See [compatibility](docs/COMPATIBILITY.md) — reports are welcome.

**Why are costs marked "Estimate"?**
Antigravity does not report costs. ZeroG computes them from the providers' published prices and the actual token counts, and names the price source and basis.

**Something went wrong — what now?**
Check [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md), then open an [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) with the matching template and attach Settings → Diagnostics → Export.

## Roadmap

Next: run with Antigravity on macOS, Linux and WSL2 (account switching and enhanced mode included) and mark them verified, keep up with new Antigravity versions, native-speaker review. Under consideration: automation rules, a network diagnostics report, local weekly reports. Everything: [ROADMAP.md](ROADMAP.md).

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md) first.

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + interface 127.0.0.1:47811 (read-only connection to your Antigravity)
pnpm check    # lint + type check + tests + build + smoke test
pnpm e2e      # end-to-end update test
```

## License

[MIT](LICENSE) © ZeroG-AGY-Toolkit contributors

## Acknowledgements

- [Google Antigravity](https://antigravity.google/) — what ZeroG enhances. Google and Antigravity are trademarks of Google LLC; ZeroG is not affiliated with Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — the structure of this README and its installation section was inspired by it (none of its code, commands or assets are used).
- Open-source dependencies: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Badges by [Shields.io](https://shields.io/); the code of conduct is inspired by the [Contributor Covenant](https://www.contributor-covenant.org/).
