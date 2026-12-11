# Installing ZeroG-AGY-Toolkit

ZeroG is a plugin for **Google Antigravity**. It is installed into Antigravity's plugin folder (`~/.gemini/config/plugins/zerog`) and runs as an Antigravity *sidecar*. The plugin ID stays `zerog` (the project's former name), so settings and data from earlier versions carry over.

- Letting your coding agent do it: [INSTALL_AGENT.md](INSTALL_AGENT.md)
- Updating: [UPDATE.md](UPDATE.md) · Removing: [UNINSTALL.md](UNINSTALL.md) · Problems: [TROUBLESHOOTING.md](TROUBLESHOOTING.md) · What is tested where: [COMPATIBILITY.md](COMPATIBILITY.md)

## Requirements

| | |
|---|---|
| Antigravity | 2.38 or later, started at least once (so `~/.gemini/config/plugins` exists). Verified with 2.38.0. |
| Windows | Windows 10 or 11, x64. PowerShell 5.1 (built in) or PowerShell 7. |
| macOS | macOS 11 or later, Apple Silicon or Intel. |
| Linux | Ubuntu 22.04 / 24.04 LTS are tested in CI; other distributions are experimental. `unzip` (or any zip tool) to unpack the release. |
| WSL2 | Experimental. ZeroG is installed wherever **Antigravity itself** runs — see [WSL2](#wsl2). |
| JavaScript runtime | The release package needs no build. The installer uses Node.js 22.13+ when it is on `PATH`; otherwise it uses the runtime that ships with Antigravity (only read, never changed). Building from source needs Node.js 22.13+ and pnpm (or npm). |
| `npm install` | Not needed for the release package. |
| Administrator / root | Not needed. Everything goes into your own profile. |
| Network | Only to download the release. ZeroG itself runs offline; its update check contacts `api.github.com` (can be turned off). |

## What the installer does

1. Checks every file of the package against its SHA-256 manifest (`zerog-manifest.json`).
2. Copies the package next to Antigravity's plugin folder (never inside it), checks it again, and only then moves it into `plugins/zerog`.
3. Keeps a full copy of the version it replaces in `~/.zerog/backups` (the newest 3; an update in the app keeps only the newest).
4. Starts the new version once in a throw-away profile and checks that it answers; if it does not, the previous version is put back.
5. If Antigravity is running and has the plugin folder open, the new version is installed **next to** the running one (`sidecars/hub/app/<version>/`) and Antigravity is asked to restart only the ZeroG service. Antigravity and its agents keep running. A version that fails to start is switched back automatically.

It never edits Antigravity's `config.json` or install folder and never touches conversations, Antigravity's own sign-in or other plugins. A folder named `zerog` that is not ZeroG is left alone (the installer stops).

## Packages

The quickest way: download one file from the [latest release](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest) and open it. Every package holds the same release, runs the same installer (everything in [What the installer does](#what-the-installer-does) applies), installs into your own profile without administrator rights, and is listed in the release's signed `SHA256SUMS.txt`.

| System | File | Steps |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Double-click. A console window shows the installer and waits for a key press at the end. |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Open it, double-click `Install ZeroG.command`, eject the disk image. |
| macOS, Homebrew | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit` then `brew install --cask zerog-agy-toolkit` |
| Debian, Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`, then, as yourself: `zerog-agy-install` |
| Any | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Unpack it, then double-click `Install ZeroG.cmd` (Windows) or `Install ZeroG.command` (macOS), or use the commands in the sections below. |

None of the packages carries an Authenticode or Apple signature (see [security.md](security.md) §7), so the first start asks you to confirm:

- **Windows**: SmartScreen may say "Windows protected your PC": choose **More info → Run anyway**. Files unpacked from a downloaded zip may show "The publisher could not be verified": choose **Run**.
- **macOS**: "cannot be opened because it is from an unidentified developer": Control-click the file, choose **Open**, then **Open** again. On macOS 15 and later: **System Settings → Privacy & Security → Open Anyway**.

**Windows setup.exe.** A self-extracting package (IExpress, part of Windows): it unpacks the release into a temporary folder, runs `Install ZeroG.cmd` there and deletes the folder afterwards. It registers nothing in Windows' app list; remove ZeroG with `uninstall.ps1` from the zip ([UNINSTALL.md](UNINSTALL.md)). `setup.exe /Q` installs without the final key press; `setup.exe /C /T:C:\some\folder` only unpacks. Its exit code is always 0 (IExpress does not pass the installer's on), so scripts should check with `install.ps1 -Doctor` or run `install.ps1` from the zip.

**macOS disk image.** The image is the unpacked release folder with `Install ZeroG.command` and a `README.txt` at the top. The installer only reads from it, so it runs straight from the mounted image; eject it afterwards.

**Homebrew.** This repository is its own tap. The cask is pinned to one stable release: it downloads that release's `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip`, and Homebrew refuses it unless its SHA-256 is the one written in the cask, which a maintainer takes from the release's `SHA256SUMS.txt` after checking that list's signature (`scripts/cask.mjs`). Then it runs `install.sh` for you, which checks every file against the package manifest; `brew uninstall --cask zerog-agy-toolkit` runs `uninstall.sh`. The cask can be a release behind the newest one: from the first install on ZeroG updates itself from signed releases only, so `brew upgrade` is not needed. Betas are not offered through Homebrew.

**Debian / Ubuntu package.** Installs the release to `/opt/zerog-agy-toolkit` and two commands, `zerog-agy-install` and `zerog-agy-uninstall` (same options as `install.sh` / `uninstall.sh`). The package itself never writes into anyone's home folder: every user who wants ZeroG runs `zerog-agy-install` once, as themselves and without `sudo` (it refuses to run as root). ZeroG then updates itself in that profile; a newer `.deb` only replaces the installer files in `/opt`. To remove: `zerog-agy-uninstall` as each user, then `sudo apt remove zerog-agy-toolkit`. Other distributions: use the zip.

**Double-click installers in the zip.** `Install ZeroG.cmd` runs `install.ps1` with `-NoProfile -ExecutionPolicy Bypass` (that one process only), shows the result, waits for a key press and passes the installer's exit code on (`"Install ZeroG.cmd" /nopause` skips the key press). `Install ZeroG.command` runs `./install.sh` in Terminal and waits for Enter. It must stay executable: Finder's Archive Utility keeps the permission; after a tool that drops it, run `chmod +x "Install ZeroG.command"`.

**Checking a download yourself.** `SHA256SUMS.txt` lists every file of the release and `SHA256SUMS.txt.sig` is its Ed25519 signature, made with the key whose public half is [`keys/update-signing.pub`](https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/keys/update-signing.pub). With OpenSSL 3 (Linux; on macOS `brew install openssl@3`):

```sh
sha256sum -c --ignore-missing SHA256SUMS.txt    # every file you downloaded must say OK
curl -fLO https://raw.githubusercontent.com/swttttt/ZeroG-AGY-Toolkit/main/keys/update-signing.pub
openssl base64 -d -A -in SHA256SUMS.txt.sig -out SHA256SUMS.txt.sig.bin
openssl pkeyutl -verify -pubin -inkey update-signing.pub -rawin -in SHA256SUMS.txt -sigfile SHA256SUMS.txt.sig.bin
```

The last command must print `Signature Verified Successfully`; stop if it does not. The in-app updater makes the same check on its own before every update.

## Windows (PowerShell)

Download, verify and install the latest stable release. Paste this into **Windows PowerShell** or **PowerShell 7**:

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

`-ExecutionPolicy Bypass` applies to that one PowerShell process only (Windows blocks unsigned scripts by default); it changes no system setting.

Or by hand: download `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` and `SHA256SUMS.txt` from the [latest release](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest), compare `(Get-FileHash .\ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip -Algorithm SHA256).Hash.ToLower()` with the line in `SHA256SUMS.txt`, unpack, and in the unpacked folder run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Options: `-Doctor` (check, change nothing), `-Restore` (reinstall the newest backup), `-Rollback` (back to the version that ran before the last update; it is kept until the next update has confirmed itself), `-Doctor -Json`.

## macOS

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

`shasum` must print `OK`; stop if it does not. Without Node.js on `PATH`, the installer uses the runtime inside `Antigravity.app` (read only).

## Linux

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

No `unzip`? `sudo apt install unzip` (Debian, Ubuntu) or `sudo dnf install unzip` (Fedora). Without Node.js on `PATH`, the installer uses Antigravity's own runtime (the `antigravity` launcher, `/usr/share/antigravity` or `/opt/Antigravity`).

Options for `install.sh`: `--doctor [--json]`, `--restore`, `--rollback`, `--help`.

## WSL2

ZeroG runs **inside Antigravity**, so it has to be installed on the side where Antigravity runs:

| Setup | Where ZeroG goes | Command |
|---|---|---|
| A. Antigravity on Windows, projects on Windows | Windows | the [Windows](#windows-powershell) steps |
| B. Antigravity on Windows, projects inside WSL (Remote-WSL) | Windows | the Windows steps, or inside WSL: `./install.sh --target windows` |
| C. Antigravity runs inside WSL2 (WSLg) | The WSL distribution | the [Linux](#linux) steps inside WSL, or `./install.sh --target linux` |

Run inside WSL without `--target`, `install.sh` looks for Antigravity on both sides: when it is only on Windows it explains and stops (exit code 3) instead of installing into the Linux file system, where Windows Antigravity would never see it; when it is on both sides it asks you to choose. `--target windows` copies the package to a Windows temp folder and runs `install.ps1` there through `powershell.exe`, because PowerShell is unreliable on `\\wsl$` paths. WSL1 cannot run desktop apps; the installer warns.

Check before installing: `./install.sh --doctor` (Linux side) or `./install.sh --doctor --target windows`.

## Enable it in Antigravity

ZeroG never changes Antigravity's settings for you. After the first install:

1. Open Antigravity → **Customizations** (or open `customization://zerog`).
2. Turn on the **ZeroG-AGY-Toolkit** plugin, then its **ZeroG-AGY-Toolkit** sidecar.
3. Open the ZeroG panel from the auxiliary pane.

Updates keep it enabled.

## Check the installation

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Doctor
```

```sh
./install.sh --doctor
```

The report lists the system and its support level, the runtime, the installed version and running slot, whether Antigravity lists the ZeroG service, and the backups. In ZeroG itself: Settings → About shows the version; Settings → Diagnostics shows the connection to Antigravity.

## Installing over an existing version

Running the installer again (same or newer version) is an update:

- ZeroG's settings and records are kept (they live in `~/.gemini/antigravity/sidecar_data/zerog`, not in the plugin folder).
- Antigravity's conversations, settings and other plugins are not touched.
- The replaced version is kept in `~/.zerog/backups`; `-Restore` / `--restore` puts the newest backup back, `-Rollback` / `--rollback` switches back to the version that ran before the last update, like Settings → Updates → **Roll back to v…**. That version stays until the next update has confirmed itself; ZeroG's data stays as it is now ([UPDATE.md](UPDATE.md#going-back-to-the-previous-version)).
- A downgrade through the in-app updater is refused; reinstalling an older package with the installer is allowed (it is what `-Restore` does).
- Antigravity does not need a restart: the ZeroG service is restarted through Antigravity. If that is not possible, the installer says so, and the new version starts the next time Antigravity starts the service.

From 0.4.0 on, ZeroG updates itself from GitHub Releases (see [UPDATE.md](UPDATE.md)); 0.3.x needs this manual install once.

## From source

```sh
git clone https://github.com/swttttt/ZeroG-AGY-Toolkit.git
cd ZeroG-AGY-Toolkit
pnpm install --frozen-lockfile
pnpm build
./install.sh                     # Windows: powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Without a `dist/` folder, `install.ps1` and `install.sh` build first, always with the exact dependency versions in `pnpm-lock.yaml` (`pnpm install --frozen-lockfile`): with pnpm when it is on PATH, else through corepack (`corepack pnpm`, the pnpm version `package.json` names); with neither they stop and say so. They never fall back to `npm install`, which would ignore the lockfile. A build from source reports its version from `package.json`; the in-app updater installs only official releases and does not replace a development build.

## Environment variables

Mainly for testing; normal installs need none.

| Variable | Effect |
|---|---|
| `ZEROG_GEMINI_DIR` | Antigravity profile folder instead of `~/.gemini` |
| `ZEROG_BACKUP_DIR` | Backup folder instead of `~/.zerog/backups` |
| `ZEROG_NATIVE_STATE_DIR` | Enhanced-mode state folder instead of `~/.zerog/native` |
