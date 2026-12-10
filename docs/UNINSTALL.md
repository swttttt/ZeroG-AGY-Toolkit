# Uninstalling ZeroG-AGY-Toolkit

Run the uninstaller from an unpacked release folder (any version from 0.4.0 on works for any installed version). If you no longer have one, download the release zip again as in [INSTALL.md](INSTALL.md); there is no need to install it.

## Commands

**Windows**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # keep ZeroG's settings and records
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # delete them too
```

**macOS and Linux**

```sh
./uninstall.sh                 # keep ZeroG's settings and records
./uninstall.sh --remove-data   # delete them too
```

**WSL2**

```sh
./uninstall.sh --target windows     # ZeroG was installed for Antigravity on Windows
./uninstall.sh                      # ZeroG was installed inside this WSL distribution
```

**Installed from a package** ([INSTALL.md](INSTALL.md#packages)): with the `.deb`, run `zerog-agy-uninstall` as each user who installed ZeroG (same options as `uninstall.sh`, no `sudo`), then `sudo apt remove zerog-agy-toolkit`; with Homebrew, `brew uninstall --cask zerog-agy-toolkit` runs `uninstall.sh` (settings kept); the Windows `setup.exe` registers nothing in Windows' app list, so use `uninstall.ps1` from the zip.

Antigravity can stay open. If it still lists ZeroG in Customizations afterwards, restart Antigravity when convenient; the entry disappears once the folder is gone.

## What is removed

| | Removed | Kept |
|---|---|---|
| Plugin folder `~/.gemini/config/plugins/zerog` | moved out | a full copy in `~/.zerog/backups` (newest 3) |
| ZeroG's settings and records `~/.gemini/antigravity/sidecar_data/zerog` | only with `-RemoveData` / `--remove-data` | otherwise kept, so a reinstall continues where you left off |
| The key that protects the AI provider keys and proxy password in those settings (Windows Credential Manager `zerog-agy:settings-key:*`; macOS Keychain / Linux Secret Service, service `zerog-agy`, account `settings-key-*`) | only with `-RemoveData` / `--remove-data`, together with the settings it protects | otherwise kept, as the settings still need it; the key of a development copy or a data folder elsewhere stays |
| Windows: Antigravity shortcuts ZeroG added flags to (`--remote-debugging-port=0` for enhanced mode; `--proxy-server=…` and `--disable-http2` for the standalone proxy) | restored to their original state: exactly the flags ZeroG added come off | flags you put there yourself |
| macOS: the "Antigravity (ZeroG)" launcher in `~/Applications` | removed, only if ZeroG created it | |
| Linux: the "Antigravity (ZeroG)" launcher `~/.local/share/applications/antigravity-zerog.desktop` (`$XDG_DATA_HOME/applications` when set) | removed, only if ZeroG created it | |
| Windows: sign-ins saved for one-click account switching (`zerog-agy:acct:*` and `zerog-agy:backup` in Credential Manager) | removed | Antigravity's own sign-in (`gemini:antigravity`) |
| macOS: sign-ins saved for one-click account switching (login Keychain, service `zerog-agy`) | removed | Antigravity's own entry (service `gemini`, account `antigravity`) |
| Linux: sign-ins saved for one-click account switching (Secret Service, service `zerog-agy`; without a keyring, the copies in `~/.zerog/vault`) | removed | Antigravity's own sign-in (keyring entry `gemini` / `antigravity`, or `~/.gemini/jetski-standalone-oauth-token`) |
| Tray / menu bar icon: the helper, `~/.zerog/tray/`, `~/.zerog/tray-state.json` | the helper is asked to quit, then the files are removed | |
| Command-line launchers `~/.zerog/bin` (`zerog`, `zerog-mcp`) | removed | MCP configurations you made in other programs (ZeroG never wrote them; remove the `zerog-mcp` entry yourself) |
| `~/.zerog/endpoint.json` (the local token for the command line, MCP and tray) | removed by the ZeroG service itself when it stops, not by the uninstaller | |
| Instances: `~/.zerog/instances.json` and the data folders in `~/.zerog/instances` | | kept (they hold each instance's Antigravity settings and open projects); folders you chose elsewhere are never touched |
| Sign-in sync log `~/.zerog/ssh-sync.json` | | kept (no sign-ins in it); sign-ins written to SSH hosts and their `.zerog-bak` copies stay on those hosts |
| Agent rules ZeroG wrote (`rules/zerog-*.md`) | removed with the plugin folder | your own `GEMINI.md` / `AGENTS.md` |

`-RemoveData` / `--remove-data` adds only ZeroG's settings and records; what the table lists as kept in `~/.zerog` stays either way.

**Never touched**: Antigravity's conversations and `brain/`, its `config.json` and install folder, its sign-in (and that of its CLI `agy`), other plugins.

`~/.zerog` (backups, enhanced-mode state, instances and the sign-in sync log) stays after an uninstall so it can be undone. Delete it yourself when you no longer need the backups; this also deletes the data folders of instances kept in `~/.zerog/instances`:

```powershell
Remove-Item -Recurse -Force "$HOME\.zerog"
```

```sh
rm -rf ~/.zerog
```

## Undoing an uninstall

From an unpacked release folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

This reinstalls the newest backup with the same checks as a normal install.
