# Updating ZeroG-AGY-Toolkit

From **0.4.0** on, ZeroG updates itself from the project's official GitHub Releases. Versions before 0.4.0 have no updater: install 0.4.0 once by hand ([INSTALL.md](INSTALL.md)), and later versions arrive in the app.

## Where updates come from

- Only **published GitHub Releases** of `swttttt/ZeroG-AGY-Toolkit` (the repository is built into each release and cannot be changed in settings). An ordinary commit or a branch never reaches anyone: a release exists only when a version tag passes the release workflow.
- **Stable** channel: releases that are not marked pre-release. **Beta** channel: also pre-releases (`vX.Y.Z-beta.N`). Stable is the default.
- Only a newer version (Semantic Versioning order) is offered. A downgrade is never installed by the updater.
- Downloads are accepted only from `github.com`, `api.github.com`, `objects.githubusercontent.com` and `release-assets.githubusercontent.com`, over HTTPS.

## When ZeroG checks

- About 90 seconds after the ZeroG service starts, then every 6 hours (1, 3, 6, 12, 24, 72 or 168 hours in settings).
- The release list is cached with its ETag, so an unchanged list costs GitHub nothing. Failures back off (5 minutes, doubling, at most 6 hours); a GitHub rate limit is waited out until the time GitHub names.
- "Check now" in the update center checks immediately.
- Turning automatic checks off stops all background requests; ZeroG then contacts GitHub only when you click "Check now".

## How you are told

| Where | What |
|---|---|
| A card at the bottom right of the ZeroG panel | **发现新版本** / New version — "ZeroG vX.Y.Z is now available." with **Update now**, **Remind me later** (24 hours) and **View changelog**. Shown once per version and session; never a pop-up dialog. |
| Antigravity's window (enhanced mode) | A short notification while the panel is in the background. |
| Sidebar | A badge on **Update center** while an update is available or ready. |
| Settings → Updates | The full status, the settings and the history. |
| Settings → About | Current version and whether an update is available. |
| After an update | "Updated to vX.Y.Z" — or, if it had to be undone, what was rolled back and why. |

**Skip this version** hides a release until a newer one appears.

## What "Update now" does

| Step | |
|---|---|
| Prepare | Checks free disk space and that this copy can update itself (an installed plugin, not a development build). |
| Download | The release zip, with progress, speed and time left; an interrupted download resumes; size limits apply. |
| Verify | SHA-256 against the release's `SHA256SUMS.txt`; when the build carries a signing key, the Ed25519 signature `SHA256SUMS.txt.sig` too. The package's own manifest must name the expected version, and every file is checked against it. The zip is read strictly: absolute paths, `..`, links, duplicate names and compression bombs are refused. |
| Back up | A full copy of the plugin folder and of ZeroG's data folder goes to `~/.orbitx/backups`. |
| Install | The new version is unpacked into its own folder **next to** the running one (`sidecars/hub/app/<version>/`), and the version pointer (`sidecars/hub/active.json`) names it as *pending*. The running version keeps running untouched. |
| Validate | Every installed file is checked against the package manifest again; on any difference the pointer goes back at once. |
| Restart | ZeroG asks Antigravity to restart **only the ZeroG service** (the same action as the restart button in Customizations). Antigravity, its window and running agents keep running. The new version checks its own panel and API, then confirms itself; the panel reloads when it answers. |

With **Install after download** off (the default), the update stops after Validate with "Restart now" — you choose the moment.

## When something goes wrong

- Any failure before the switch leaves the running version exactly as it was; the downloaded files are deleted.
- After the switch, the new version must confirm itself. If it cannot be loaded, the boot loader goes back to the previous version in the same start. If it crashes on startup, it gets two more starts, then the previous version comes back.
- After it starts, ZeroG checks its own panel and API; if that fails and **Roll back on failure** is on (the default), it switches back and restores the data backup.
- A version that had to be rolled back is never installed automatically again; you can still install it by hand.
- Every case is recorded in the update history and shown as a notice.

## Settings (Settings → Updates)

| Setting | Default | |
|---|---|---|
| Check automatically | On | Off: no background requests at all. |
| Channel | Stable | Beta adds pre-releases. |
| Check interval | 6 hours | 1 hour to 7 days. |
| Ask before downloading | On | Off: new versions are downloaded and verified in the background; you are asked before installing. |
| Install after download | Off | On: a downloaded, verified version is installed in the background; the restart still waits for you. |
| Roll back on failure | On | Go back when the new version fails its own checks after starting. |

## Update history

Settings → Updates → History lists every update, rollback and failure — time, from and to version, channel, source (GitHub release, installer, rollback), checksum and signature result, and the reason when it failed. It stays on this computer.

## Rolling back

- In the app: Settings → Updates → **Roll back to vX.Y.Z** (the version that ran before the last update), with confirmation.
- From the command line, in an unpacked release folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Rollback
```

```sh
./install.sh --rollback
```

- To put back the newest full backup instead (for example after an uninstall):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

## Updating by hand

Download and run the installer of the newer release exactly as in [INSTALL.md](INSTALL.md); it is the same procedure as a first install and keeps settings, records and other plugins. Use this for versions before 0.4.0, for an offline computer (copy the zip and `SHA256SUMS.txt` over), or when you turned updates off.

## What the updater never does

- Run scripts from the download, or anything not inside the verified package.
- Use third-party mirrors.
- Close Antigravity, restart its window, or stop an agent.
- Touch conversations, Antigravity's settings and sign-in, or other plugins.
- Send anything about you: the only requests are GitHub's public release list and the release files.
