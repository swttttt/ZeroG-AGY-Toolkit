# Troubleshooting

Start with the doctor; it changes nothing:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Doctor
```

```sh
./install.sh --doctor
```

Inside ZeroG, **Settings → Diagnostics** checks the connection to Antigravity (language server, account, quota, models, conversation index, sidecar, MCP) and the compatibility of every Antigravity interface element ZeroG uses. **Export diagnostics** saves one JSON file — versions, checks, compatibility, performance, redacted log, non-sensitive settings; no conversation content, prompts, e-mail addresses or credentials, and your home folder shown as `~` — attach it to a bug report.

## Installation

| Symptom | What to do |
|---|---|
| `Antigravity plugin folder not found` | Start Antigravity once on this account (it creates `~/.gemini/config/plugins`). In WSL, see [WSL](#wsl). |
| `Node.js 22.13 or newer is required` | The release package can use Antigravity's runtime: make sure Antigravity is installed in its usual place (Windows `%APPDATA%\Antigravity\bin\agy-node.cmd` exists after Antigravity has started once; macOS `/Applications/Antigravity.app`; Linux the `antigravity` launcher). Otherwise install Node.js 22.13+ from nodejs.org. |
| Windows: `running scripts is disabled on this system` | Start the script with `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1` (affects only that process). |
| `… exists but is not a ZeroG-AGY-Toolkit plugin; refusing to touch it` | Another plugin uses the folder name `zerog`. ZeroG will not overwrite it; move it away yourself if it is yours. |
| `… did not start after installing` / `did not start in a test run` | The new version could not start here; the previous version was left or put back. Export diagnostics (or run the doctor) and open an issue. |
| Installed, but nothing in Antigravity | First install: Antigravity → Customizations → turn on the ZeroG-AGY-Toolkit plugin **and** its sidecar, then open ZeroG from the auxiliary pane. |
| `The ZeroG service has not confirmed the new version yet` | Antigravity has not restarted the ZeroG service. Customizations → ZeroG-AGY-Toolkit sidecar → restart, or restart Antigravity when convenient. |
| SHA-256 mismatch while downloading | Delete the files and download again from the official Releases page. If it persists, do not install; report it (see [SECURITY.md](../SECURITY.md)). |
| Linux: `unzip: command not found` | `sudo apt install unzip` / `sudo dnf install unzip`, or unpack with any archive tool. |
| macOS/Linux: `permission denied` running `./install.sh` | The archive tool dropped the execute bit: run `sh ./install.sh` instead. |

## In-app updates

The update center (sidebar → Update center) shows the step that failed and the reason; the same text is in Settings → Updates → History.

| Message | Meaning | What to do |
|---|---|---|
| Offline / timed out | GitHub could not be reached | Nothing; ZeroG retries with backoff. Check a proxy or firewall if it persists. |
| Rate limited | GitHub's limit for unauthenticated requests (60 an hour per IP, shared with other tools) | ZeroG waits until GitHub's reset time. |
| Checksum does not match | The download differs from `SHA256SUMS.txt` | The file was deleted and nothing changed. Try again later; report it if it repeats. |
| Signature | `SHA256SUMS.txt.sig` missing or wrong while this build expects one | Not installed. Report it: a release must be signed when the build carries the key. |
| Package problem / wrong version | The zip's manifest or files do not match the release | Not installed. Report it. |
| Not enough disk space | Less free space than the update needs | Free some space and retry. |
| Files in use | A file could not be written | Retry; the running version is untouched. |
| Cannot update: development build / not installed as a plugin | The running ZeroG is a build from source or a standalone server | Install a release with the installer; updates work from there. |
| Rolled back: did not start / could not be loaded / failed its checks | The new version was switched back | You are on the previous version with your data. The version is not installed automatically again. Export diagnostics and open an issue. |

To go back by hand: Settings → Updates → **Roll back**, or `install.ps1 -Rollback` / `./install.sh --rollback`.

## Running

| Symptom | What to do |
|---|---|
| Panel says "Not connected" | Antigravity is not running or its language server is still starting; ZeroG reconnects by itself. |
| No components in Antigravity's window | They need enhanced mode (Settings → Native UI). Diagnostics → Compatibility shows elements "not seen since the update" after an Antigravity upgrade. |
| A component disappeared | Components that keep failing switch themselves off to protect Antigravity. Turn it on again in Settings → Native UI, or export diagnostics. |
| After switching accounts it is the wrong account | The saved sign-in may have expired: use "Restore the sign-in from before the switch", or sign in again and turn one-click switching back on. |
| AI provider keys or the proxy password are empty after a start | They are kept encrypted in `settings.json` with a key in the system's credential store. Log `the credential store did not answer`: the keyring is locked (Linux) or did not respond; unlock it and save any setting, and they come back. Log `could not be opened … enter them again`: the key is gone (the credential was deleted, or the data folder came from another computer); enter them again. See [security.en.md](security.en.md#5-credentials-and-data). |
| Saving an AI key or the proxy password fails: `The system credential store did not answer` | The credential store exists but does not answer, and ZeroG will not fall back to plain text there. Unlock the keyring (Linux: start or unlock the Secret Service) and save again. |
| Preview says files on network shares are not previewed | Preview opens only files on this computer's own disks (a share would receive your Windows sign-in). Copy the file to a local folder, or map the share to a drive letter you trust. |
| SSH usage says the host's answer stopped before its end | The output was cut short (a dropped connection, or more than 32 MB); the conversation it stopped in was left out and the rest was kept. Pull again. |

## WSL

| Symptom | Cause and fix |
|---|---|
| `This is WSL, and Antigravity is installed on Windows` (exit 3) | Expected: ZeroG must go where Antigravity runs. Use `./install.sh --target windows`, or run `install.ps1` from Windows. |
| `Antigravity was found both on Windows and inside this WSL distribution` (exit 3) | Choose: `--target windows` or `--target linux`. |
| `Windows interop is not available here` | `cmd.exe`, `powershell.exe` or `wslpath` are not reachable (interop disabled in `/etc/wsl.conf`, or `/mnt/c` not mounted). Run `install.ps1` from Windows. |
| `this is WSL1` warning | WSL1 cannot run desktop apps; Antigravity inside WSL needs WSL2 with WSLg. |
| ZeroG installed inside WSL does not show up in Antigravity on Windows | Windows Antigravity reads `C:\Users\<you>\.gemini`, not the Linux home. Uninstall with `./uninstall.sh` and install with `--target windows`. |

## Reporting a problem

Open an issue with the matching template (installation, update, compatibility, bug) and attach the diagnostics export or the doctor output. Security problems: privately, as described in [SECURITY.md](../SECURITY.md).
