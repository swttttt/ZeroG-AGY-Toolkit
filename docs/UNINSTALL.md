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

Antigravity can stay open. If it still lists ZeroG in Customizations afterwards, restart Antigravity when convenient; the entry disappears once the folder is gone.

## What is removed

| | Removed | Kept |
|---|---|---|
| Plugin folder `~/.gemini/config/plugins/orbitx` | moved out | a full copy in `~/.orbitx/backups` (newest 3) |
| ZeroG's settings and records `~/.gemini/antigravity/sidecar_data/orbitx` | only with `-RemoveData` / `--remove-data` | otherwise kept, so a reinstall continues where you left off |
| Windows: Antigravity shortcuts ZeroG added `--remote-debugging-port=0` to (enhanced mode) | restored to their original state | |
| macOS: the "Antigravity (ZeroG)" launcher in `~/Applications` | removed, only if ZeroG created it | |
| Windows: sign-ins saved for one-click account switching (`zerog-agy:*` in Credential Manager) | removed | Antigravity's own sign-in (`gemini:antigravity`) |
| Agent rules ZeroG wrote (`rules/zerog-*.md`) | removed with the plugin folder | your own `GEMINI.md` / `AGENTS.md` |

**Never touched**: Antigravity's conversations and `brain/`, its `config.json` and install folder, its sign-in, other plugins.

`~/.orbitx` (backups and enhanced-mode state) stays after an uninstall so it can be undone. Delete it yourself when you no longer need the backups:

```powershell
Remove-Item -Recurse -Force "$HOME\.orbitx"
```

```sh
rm -rf ~/.orbitx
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
