# Updating ZeroG-AGY-Toolkit

From **0.4.0** on, ZeroG updates itself from the project's official GitHub Releases. Versions before 0.4.0 have no updater: install 0.4.0 once by hand ([INSTALL.md](INSTALL.md)), and later versions arrive in the app.

## Where updates come from

- Only **published GitHub Releases** of `swttttt/ZeroG-AGY-Toolkit` (the repository is built into each release and cannot be changed in settings). An ordinary commit or a branch never reaches anyone: a release exists only when a version tag passes the release workflow.
- **Stable** channel: releases that are not marked pre-release. **Beta** channel: also pre-releases (`vX.Y.Z-beta.N`). Stable is the default.
- Only a newer version (Semantic Versioning order) is offered. A downgrade is never installed by the updater.
- Downloads are accepted only from `github.com`, `api.github.com`, `objects.githubusercontent.com` and `release-assets.githubusercontent.com`, over HTTPS.

## When ZeroG checks

- About 90 seconds after every start of the ZeroG service, then every hour (1, 3, 6, 12, 24, 72 or 168 hours in settings).
- The release list is cached with its ETag, so an unchanged list costs GitHub nothing. Failures back off (5 minutes, doubling, at most 6 hours); a GitHub rate limit is waited out until the time GitHub names.
- "Check now" in the update center checks immediately.
- Turning automatic checks off stops all background requests; ZeroG then contacts GitHub only when you click "Check now".

## How you are told

| Where | What |
|---|---|
| A card at the bottom right of the ZeroG panel | **发现新版本** / New version — "ZeroG vX.Y.Z is now available." with **Update now**, **Remind me later** (24 hours) and **View changelog**. Shown once per version and session; never a pop-up dialog. |
| Antigravity's window (enhanced mode) | A button with the new version in the title bar, and a card at the bottom right that opens by itself once per version while the window is in front and nothing else is open (on the welcome page too, and above the input box, never over it). The card shows the two versions, when the release came out, its first entries from the release notes with their kind (new, improved, fixed, security, removed) in the interface language (from releases after 0.6.1 on; the translation comes from the release's `release.json` and is shown only when that file matches the release's `SHA256SUMS.txt`, signed when the build carries a signing key; otherwise, or when a release brings no translation, in English) and a link to the rest, and whether the package is signed and how large it is. **Update now**, **Later** (24 hours) or **Skip this version**. After **Update now** the card stays and shows one bar for the whole update with the time left and the steps download → verify → install → restart, and the title bar button a progress ring; a failure says why (network, disk space, verification) with **Retry**. Afterwards the card says "ZeroG updated to vX.Y.Z" with what is new. Esc or × closes the card; the title bar button opens it again. |
| Antigravity's window (enhanced mode) | A short system notification while the window is in the background. |
| Sidebar | A badge on **Update center** while an update is available or ready. |
| Settings → Updates | The full status, the settings and the history. |
| Settings → About | Current version and whether an update is available. |
| After an update | "Updated to vX.Y.Z" — or, if it had to be undone, what was rolled back and why. |

**Skip this version** hides a release until a newer one appears.

## What "Update now" does

One click, in the title bar or in the panel: ZeroG goes through every step below and restarts its own service by itself.

| Step | |
|---|---|
| Prepare | Checks free disk space and that this copy can update itself (an installed plugin, not a development build). |
| Download | First the release's `SHA256SUMS.txt` and, when the build carries a signing key, its Ed25519 signature `SHA256SUMS.txt.sig`: a release whose signature does not verify, or whose list does not name the package, is refused before the package is downloaded. Then the release zip, with progress, speed and time left; an interrupted download resumes; size limits apply. |
| Verify | The zip is read once, and its SHA-256 is checked against that list; the package's own manifest must name the expected version, and every file is checked against it, all from the same bytes. The zip is read strictly: absolute paths, `..`, links, names Windows cannot hold (device names such as `CON`, `NUL`, `COM1`, also with an extension), names that differ only in case or in Unicode composition, and compression bombs are refused. |
| Back up | A full copy of the plugin folder and of ZeroG's data folder goes to `~/.zerog/backups`; only the newest copy of each is kept, plus the data copy the way back to the version before still needs. |
| Install | The new version is unpacked into its own folder **next to** the running one (`sidecars/hub/app/<version>/`), and the version pointer (`sidecars/hub/active.json`) names it as *pending*. The running version keeps running untouched. |
| Validate | Every installed file is checked against the package manifest again; on any difference the pointer goes back at once. |
| Restart | ZeroG asks Antigravity to restart **only the ZeroG service** (the same action as the restart button in Customizations). Antigravity, its window and running agents keep running. The new version checks its own panel and API, then confirms itself; the panel reloads when it answers. |
| Clean up | Once the new version has confirmed itself, older versions' folders and anything an unfinished update left behind are deleted. The version it replaced stays, as the way back (see [Going back](#going-back-to-the-previous-version)), and so does the backup from Back up. |

A version installed in the background (**Install after download** on) stops after Validate and waits for you: **Restart now** in the window's card or in the panel restarts into it.

## When something goes wrong

- Any failure before the switch leaves the running version exactly as it was; the downloaded files are deleted.
- If ZeroG or the computer stops while the few files outside the version folders (`plugin.json`, the boot loader…) are being replaced, a journal (`sidecars/hub/app/.journal.json`) is left behind, and the next start puts those files back from the copies taken just before, so the plugin folder never holds a mix of two versions.
- After the switch, the new version must confirm itself. If it cannot be loaded, the boot loader goes back to the previous version in the same start. If it crashes on startup, it gets two more starts, then the previous version comes back. An update undone this way leaves the way back as it was before it.
- After it starts, ZeroG checks its own panel and API; if that fails and **Roll back on failure** is on (the default), it switches back and restores the data backup.
- A version that had to be rolled back is never installed automatically again; you can still install it by hand.
- Every case is recorded in the update history and shown as a notice.

## Settings (Settings → Updates)

| Setting | Default | |
|---|---|---|
| Check automatically | On | Off: no background requests at all. |
| Channel | Stable | Beta adds pre-releases. |
| Check interval | 1 hour | 1 hour to 7 days. |
| Ask before downloading | On | Off: new versions are downloaded and verified in the background; you are asked before installing. |
| Install after download | Off | On: a downloaded, verified version is installed in the background; the restart still waits for you. |
| Roll back on failure | On | Go back when the new version fails its own checks after starting. |

## Update history

Settings → Updates → History lists every update, rollback and failure — time, from and to version, channel, source (GitHub release, installer, rollback), checksum and signature result, and the reason when it failed. It stays on this computer.

## Going back to the previous version

Settings → Updates → **Roll back to v…** switches back to the version that ran before the last update; the ZeroG service restarts once, Antigravity is not affected. That version stays on disk (`sidecars/hub/app/<version>/`) until the next update has confirmed itself, so one previous version is kept at a time, and an update that failed and was undone does not replace it.

Rolling back also puts back the files outside the version folder (`plugin.json`, the boot loader…) as that version had them. ZeroG's own data (settings, prompts, records) stays as it is now: a rollback can come days after the update. Only an update that fails its checks is undone together with its data, from the copy taken just before it. The version you went back from is then skipped: it is no longer offered in the title bar or installed in the background, until a newer one appears; **Check for updates** still lists it.

`-Rollback` / `--rollback` of the installer does the same.

Once there is no previous version (after a fresh install, or after a rollback), the full backup taken just before the last update stays in `~/.zerog/backups`; reinstall it from an unpacked release folder (this also works after an uninstall):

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
