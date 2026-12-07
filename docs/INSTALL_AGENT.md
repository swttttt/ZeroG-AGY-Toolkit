# Installation guide for coding agents

This page is written for an AI coding agent (Antigravity's own agent, or any other) that a person has asked to install or update ZeroG-AGY-Toolkit on **their own computer**. Follow it step by step. A person can read it too: every step is an ordinary command from [INSTALL.md](INSTALL.md).

Official source: **https://github.com/swttttt/ZeroG-AGY-Toolkit** — releases only from its [Releases page](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases).

## Rules

1. Download only from the official repository's GitHub Releases. No mirrors, forks, gists, paste sites or "one-line installer" URLs.
2. Never pipe a download into a shell (`curl … | sh`, `iwr … | iex`). Download the files, verify them, then run the installer that is inside the verified package.
3. Verify the SHA-256 of the zip against `SHA256SUMS.txt` from the same release. On a mismatch, stop and report it; do not retry from another source.
4. Use only the package's own installer (`install.ps1` on Windows, `install.sh` on macOS, Linux and WSL). Do not copy files into Antigravity's folders by hand.
5. Do not close, kill or restart Antigravity, its language server or any running agent. The installer restarts only the ZeroG service, through Antigravity. If something needs a restart of Antigravity, tell the person at the end and let them do it.
6. Do not edit Antigravity's `config.json`, its install folder, its conversations (`~/.gemini/antigravity/brain`, `conversations`), its sign-in, or other plugins.
7. Do not delete `~/.zerog` or `~/.gemini/antigravity/sidecar_data/zerog`: they hold ZeroG's backups, settings and records.
8. Do not use administrator / root rights. Nothing here needs them.
9. Do not change system settings (execution policy, PATH, shell profiles). On Windows, `-ExecutionPolicy Bypass` on the one `powershell` command line is enough.
10. Do not print, copy or upload tokens, sign-in data or files from `~/.gemini`.

## Steps

### 1. Read the documentation

Read the project's README and this page. If the person asked for a specific version or for the Beta channel, note it; otherwise install the latest **stable** release (`/releases/latest`, which never returns a pre-release).

### 2. Check the system

| Check | Windows (PowerShell) | macOS / Linux / WSL (sh) |
|---|---|---|
| OS and architecture | `[Environment]::OSVersion.Version; $env:PROCESSOR_ARCHITECTURE` | `uname -sm; cat /etc/os-release 2>/dev/null \| head -n 3` |
| WSL? | – | `grep -qi microsoft /proc/version && echo WSL` |
| Antigravity profile | `Test-Path "$HOME\.gemini\config\plugins"` | `test -d ~/.gemini/config/plugins && echo yes` |
| Node.js (optional) | `node --version` | `node --version` |
| unzip (Linux) | – | `command -v unzip` |

- No `~/.gemini/config/plugins`: Antigravity has not been started on this account (or not on this side of WSL). Ask the person to start Antigravity once, then continue.
- Node.js is optional for the release package: without Node.js 22.13+, the installer uses Antigravity's own runtime. Do not install Node.js unless the person agrees.
- Supported: Windows 10/11, macOS 11+, Ubuntu 22.04/24.04 (others experimental), WSL2 (experimental). See [COMPATIBILITY.md](COMPATIBILITY.md). On anything else, report it and stop.

**WSL**: ZeroG must be installed where Antigravity runs. If Antigravity runs on Windows (also when the projects are in WSL), install on Windows — run the Windows steps from Windows, or from WSL with `./install.sh --target windows` after step 5. If Antigravity runs inside WSL (WSLg), use the Linux steps. If unsure, run step 5 without `--target`: the installer detects it and stops with an explanation (exit code 3) instead of guessing.

### 3. Check what is installed now

If `~/.gemini/config/plugins/zerog` exists, note its version (in `zerog-manifest.json`, field `version`). Running the installer over it is an update; settings, records and conversations are kept. If the folder exists but is not ZeroG, the installer refuses to touch it — report that and stop.

### 4. Download and verify the latest release

Windows:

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
```

macOS (use `sha256sum -c -` instead of `shasum -a 256 -c -` on Linux and WSL):

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | shasum -a 256 -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
```

The checksum command must report `OK` (Windows: no error). Every release also has `SHA256SUMS.txt.sig`, an Ed25519 signature of `SHA256SUMS.txt`; ZeroG's in-app updater checks it before every update and refuses a release without a valid one. For a first install, the SHA-256 check above is the required step; to check the signature as well, see [INSTALL.md](INSTALL.md#packages) ("Checking a download yourself").

### 5. Check, then install

Windows:

```powershell
$pkg = "$dir\ZeroG-AGY-Toolkit-$($rel.tag_name)"
powershell -NoProfile -ExecutionPolicy Bypass -File "$pkg\install.ps1" -Doctor
powershell -NoProfile -ExecutionPolicy Bypass -File "$pkg\install.ps1"
```

macOS / Linux / WSL:

```sh
"./ZeroG-AGY-Toolkit-$TAG/install.sh" --doctor
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

`--doctor` / `-Doctor` changes nothing; read its "Problems" list before installing. Exit codes of the installer: `0` done, `1` failed (nothing changed, or the previous version was put back — the message says which), `2` installed but the new version did not start and the previous one was restored, `3` (WSL) Antigravity's location needs a decision: use `--target windows` or `--target linux` as the message says.

If the installer stops because the plugin's files are in use, ask the person to turn off the ZeroG sidecar in Antigravity → Customizations, or to quit Antigravity, then run the same command again. Do not end the process yourself.

### 6. Verify

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$pkg\install.ps1" -Doctor
```

```sh
"./ZeroG-AGY-Toolkit-$TAG/install.sh" --doctor
```

Expected: `Installed <version>`, and once Antigravity has started the service, `Service` reports it. `zerog-manifest.json` in the plugin folder carries the new version.

### 7. Report and hand over

Tell the person:

- the version installed and the version it replaced (if any), and where the backup is (`~/.zerog/backups`);
- the doctor result;
- on a **first install**, the step only they can do: Antigravity → **Customizations** (or `customization://zerog`) → turn on the **ZeroG-AGY-Toolkit** plugin and its sidecar → open ZeroG from the auxiliary pane;
- if the installer said the new version starts "the next time Antigravity starts the service", that restarting the ZeroG sidecar in Customizations (or restarting Antigravity when convenient) finishes the update.

Delete the downloaded files in the temporary folder afterwards if the person wants.

## Prompt to give your agent

```text
Install (or update) ZeroG-AGY-Toolkit, the Google Antigravity plugin, on this computer.
Follow https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md exactly:
read the README and that guide first; check the OS, WSL and the Antigravity profile; download the
latest stable release only from github.com/swttttt/ZeroG-AGY-Toolkit/releases; verify the zip's
SHA-256 against SHA256SUMS.txt and stop on a mismatch; run the package's own installer with
--doctor first, then install; keep my ZeroG settings, conversations and other plugins; never edit
Antigravity's files, never close or restart Antigravity or running agents, never pipe a download
into a shell, never use admin rights. Afterwards run the doctor again and report the installed
version, the backup location and anything I still need to do (enable the plugin in Customizations
or restart the ZeroG sidecar).
```
