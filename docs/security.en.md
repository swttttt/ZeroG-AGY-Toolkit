[简体中文](security.md)

# Security and privacy audit (2026-12-06, v0.3.0; v0.3.1 adds macOS; v0.3.2 adds usage across devices and agent rules; v0.5.0 adds account switching on macOS / Linux, quota readings through agy, switching on low quota, the local token with the command line / MCP, sign-in sync over SSH, instances and the tray icon; v0.6.0 adds AI helpers and external subagents, the standalone global proxy, SSH remote reading and settings sync, WSL2, the sidebar entry, file actions and preview in the window, the check after an Antigravity update and a list of every network connection, checked against the v0.6.2 code)

This file records ZeroG's security boundaries, how they were audited and what was found. Every conclusion has matching code or a test; the static checks are in `tests/security.test.ts` and run with every `pnpm test`.

## 1. ZeroG's own local service

| Item | What ZeroG does | Where |
|---|---|---|
| Listening address | `127.0.0.1` only | `src/server/http.ts` (asserted by a test) |
| Authentication | In plugin mode every `/api/*` request needs the Sidecar token Antigravity hands out or the local token (next row), compared in constant time | `http.ts` `tokensMatch` |
| Local token | For the command line, the MCP server and the tray icon: generated only by the sidecar Antigravity starts (32 random bytes, new on every start), written to `~/.zerog/endpoint.json`; accepted only as `Authorization: Bearer` from a loopback address. Same rights as the Sidecar token, see section 13 | `src/server/endpoint-file.ts`, `http.ts` |
| DNS rebinding | Standalone mode (no token) rejects a `Host` that is not local | `isLoopbackHost` |
| Cross-site requests | Requests other than GET are accepted only as `application/json`, so cross-site forms are stopped by the CORS preflight | `http.ts` |
| Request body | 256 KiB at most | `BODY_LIMIT` |
| Interface | CSP: `script-src 'self'`, `object-src 'none'`, `form-action 'none'` and more | `CSP` |
| Static files | The resolved path must be inside the UI folder | `serveStatic` |
| Logs | Before writing, masks tokens (`token=`), CSRF tokens, keys starting with `sk-` and `AIza`, the values of `Authorization` / `x-api-key` / `x-goog-api-key`, and e-mail addresses; proxy addresses are written only masked (section 18) | `src/server/logger.ts` |

## 2. The debug port of enhanced mode

Enhanced mode starts Antigravity with `--remote-debugging-port=0`. Measured on 2026-12-06 on this computer (Antigravity 2.38.0):

- The port listens on `127.0.0.1` only (`Get-NetTCPConnection -State Listen` shows only `127.0.0.1:<random port>`).
- The port number is random and written to `%APPDATA%\Antigravity\DevToolsActivePort` (readable by the current user only); on macOS it is `~/Library/Application Support/Antigravity/DevToolsActivePort` (not measured on a Mac).
- Antigravity refuses a WebSocket handshake that carries a web origin (`Origin: http://evil.example`): `HTTP/1.1 403 Forbidden`. So web pages in a browser cannot control Antigravity.
- ZeroG connects only to a port whose `/json/version` reports `Antigravity/<version>` (not when the port file is stale or another program holds the port); it attaches only to Antigravity window pages at `https://127.0.0.1`, and the WebSocket must lead back to the same loopback port (`src/native/devtools.ts`).
- ZeroG's code runs in its own isolated world; it and the page's own scripts cannot see each other.

**What cannot be tightened further**: Chromium's debug port has no authentication. Switching to `--remote-debugging-pipe` would need ZeroG to start and own Antigravity as its parent process, which would break the way users normally start it (shortcuts, taskbar), so it is not used. While enhanced mode is on, **other programs on this computer (including programs of other users signed in to it) can connect to and control Antigravity**. How this is handled:

- Enhanced mode is off by default, with one exception: on Windows, while Antigravity's interface translation is on (it is by default) and the interface language has a built-in table (Simplified / Traditional Chinese, and since v0.6.0 also Japanese, Korean, Spanish, French, German, Portuguese (Brazil), Russian, Vietnamese, Turkish and Thai, 10 more), the ZeroG service Antigravity starts adds the flag to the current user's Antigravity shortcuts by itself (after a backup; never again once the user has restored them), and Antigravity enters enhanced mode the next time it is started from a shortcut. Since v0.6.0 the interface language follows the system by default, so a new ZeroG install on Windows in one of these languages does this (`src/native/auto.ts`). Every other way to turn it on (restart into it, change the shortcuts, create a launcher on macOS / Linux) needs the user to act; on macOS, "relaunch into enhanced mode on a cold start" is off by default, and when turned on it never restarts while a task runs, waits at least 10 minutes between two restarts and restarts at most twice an hour;
- the Settings page states this risk plainly and explains that web pages cannot connect;
- shortcut changes are backed up first, can be undone with one click and are undone automatically when ZeroG is uninstalled; undoing removes only `--remote-debugging-port=0`, so the proxy flags of section 18 stay in the shortcuts. The macOS launcher is a separate small app in `~/Applications`; it does not change Antigravity.app, is created only when the user clicks, and is deleted on uninstall (only one carrying ZeroG's mark). The Linux launcher is `~/.local/share/applications/antigravity-zerog.desktop` (respecting `XDG_DATA_HOME`); it is created only when the user clicks, ZeroG rewrites or deletes only a file carrying its mark, and the uninstaller does **not** delete it: remove it in Settings. Starting Antigravity the normal way closes the port.

## 3. Command injection

Every place that starts another program was audited:

| Call | How |
|---|---|
| `git` (Projects page, workspaces) | `execFile` + argument array; `-c core.fsmonitor=false -c diff.external= --no-pager`; `GIT_TERMINAL_PROMPT=0`; timeout |
| PowerShell (shortcuts, restart, account switching) | `spawn` + argument array, the script passed with `-EncodedCommand`; **all input goes as JSON in the environment variable `ZEROG_PS_INPUT`**, never spliced into the script text |
| Detached scripts (restart, account switching) | The script is written to ZeroG's state folder and started through Explorer; argument values with quotes, line breaks or a **trailing backslash** are rejected (a trailing backslash would escape the closing quote; added in this audit) |
| `cmdkey.exe` (removing saved sign-ins on uninstall) | `execFile` + argument array; only target names that strictly match `zerog-agy:acct:<12 hex digits>` / `zerog-agy:backup` |
| `explorer.exe` (starting detached scripts) | Argument array; opens only `.lnk` files ZeroG wrote itself |
| macOS restart (`/bin/sh`, detached) | The script is fixed text (`MAC_RELAUNCH_SCRIPT`) written to ZeroG's state folder; app path, bundle ID, name and arguments are passed as positional parameters and always quoted; app paths with line breaks are rejected; quitting uses `osascript` with `on run argv` to receive the bundle ID, which is never spliced into AppleScript text; no `kill` |
| macOS launcher (`osacompile`) | `execFile` + argument array; the app path is written as an AppleScript string with quotes and backslashes escaped, and handed to `open -a` at run time through `quoted form of`; an icon file name containing a path separator is not used |
| `plutil` / `PlistBuddy` | Read only Antigravity's `Info.plist` (bundle ID, icon name, executable name) |
| `/usr/bin/security` (macOS Keychain, account switching) | `spawn` + argument array; service name, account name and value are checked against their formats first; writing uses `security -i`, which reads its commands from standard input, so the value never appears in the process list; older macOS without interactive mode falls back to putting the value on the command line (see section 7) |
| `secret-tool` (Linux Secret Service, account switching) | `spawn` + argument array; the value for `store` goes through standard input |
| macOS / Linux switch script (`/bin/sh`, detached) | The script is fixed text (`POSIX_SWITCH_SCRIPT`); every value is passed as a positional parameter and always quoted; on macOS `osascript` with `on run argv` asks Antigravity to quit, on Linux Antigravity's main process gets SIGTERM; reading and writing the sign-in is done by ZeroG's own runtime (`--zerog-account-swap`), and the job file holds only account ids and storage locations, no sign-in |
| `agy` (quota of other accounts) | `spawn` + argument array (`--version`, `usage --json`), no shell; environment and temporary folder in section 11; 30-second timeout |
| `ssh` (sign-in sync) | `spawn` + argument array, the host only after `--` ends the options; host names are checked against an allow-list first; the script run on the remote side is fixed text sent through standard input (section 14) |
| Instances (Antigravity's executable; on Windows PowerShell lists and closes processes; macOS uses `open -n -a`; other systems use `ps`) | Argument arrays; extra arguments only as `--flag` / `--flag=value`, with a block list (section 15); PowerShell input goes through `ZEROG_PS_INPUT` |
| Tray helper (Windows PowerShell, macOS `osascript -l JavaScript`, Linux `yad`) | The script text is fixed in the code with no user data spliced in; every text shown is read from `tray-state.json`; on macOS `curl` is started through NSTask with an argument array (no shell), and on macOS and Linux the token reaches `curl` through standard input (`-K -`), never on the command line (section 16) |
| Linux restart (`/bin/sh`, detached) | The script is fixed text (`LINUX_RELAUNCH_SCRIPT`) written to ZeroG's state folder; the executable path and arguments are passed as positional parameters and always quoted; processes whose command line contains that path get SIGTERM; if they have not quit within 60 seconds it gives up and does not restart |
| `codex` / `claude` (external subagents) | `spawn` + argument array, no shell; the task text is one of the arguments (so it shows in the process list); the environment drops `ELECTRON_*`, `ANTIGRAVITY_*`, `ZEROG_*`, `VSCODE_*`; 10-minute timeout (section 17) |
| `ssh` (remote reading, settings push / pull) | As for sign-in sync: argument array, host checked first, the remote script is fixed text sent through standard input (section 19) |
| `wsl.exe` (WSL2) | `spawn` + argument array: `--list --verbose`, `-d <distribution> -- sh -s`; distribution names only of letters, digits and `._-` (64 at most); the remote script is the same fixed text as SSH sign-in sync, sent through standard input; 20-second timeout (section 19) |
| File quick actions (Windows `explorer.exe`, macOS `open`, Linux `xdg-open`) | Argument array, no shell; the path must be an existing absolute path (on Windows starting with a drive letter or `\\server\`), without double quotes, NUL or line breaks, at most 4096 characters; on Windows "Show in folder" is the single argument `/select,"<path>"` (passed to Explorer as is; the path cannot contain a double quote) (section 21) |
| Clipboard (macOS `pbcopy`, Windows `powershell.exe Set-Clipboard`, Linux `wl-copy` / `xclip` / `xsel`) | Argument array; the PowerShell command is fixed text; the text goes through standard input, at most 2 million characters, 5-second timeout |
| `git checkout` (switching branches in the window) | As in the `git` row; the branch name is checked against git's naming rules first (no leading `-`, no whitespace or control characters, no `..`, `@{` and so on) and must be an existing local branch (`show-ref --verify`); as when switching in a terminal, the repository's own `post-checkout` hook runs |
| Opening a folder dropped onto the window in Antigravity | Antigravity's executable + the folder as one argument (on macOS `/usr/bin/open -a <app> -- <folder>`), started detached, no shell; the environment drops the same four groups of variables; the folder must be an existing absolute path |
| Read-only system queries (macOS `scutil --proxy`, `defaults read -g AppleLanguages`; Windows `reg.exe query`) | `execFile` + argument array, the arguments are fixed text; 1.5-second / 3-second timeouts; they read only the system proxy and the system language |

Static checks in `tests/security.test.ts`: the source has no `execSync`, no `child_process.exec`, no `shell: true`; every `spawn` / `execFile` gets an argument array.

## 4. Path traversal

| Input | Constraint |
|---|---|
| Workspace / project path (`?path=`) | Only folders Antigravity's conversations have reported (compared against that list); arbitrary paths are never probed |
| Conversation id | Always checked with `isSessionId` (UUID format) before it is used in a file name or a call |
| Account id | 12 hex digits |
| Export file name (the window's Export writes to the Downloads folder) | Path separators and characters Windows forbids are removed, as are leading dots and spaces; device names such as `CON` / `NUL` / `COM1` get a leading `_`; at most 180 characters (added in this audit; `cleanName` has tests) |
| Static files | After normalising, the path must be inside the UI root |
| File actions in the window (show in folder, open in the default app, preview) | Any existing absolute path (from a file link or menu the user clicks in Antigravity's window), **not limited to the workspace**; path format constraints in section 3; preview accepts only 6 extensions (section 21) |
| Paste as file (v0.6.0) | Writes only to `.zerog/pasted/` in the conversation's first workspace, plus a `.gitignore` in `.zerog/` that ignores everything; the file name is cleaned with `cleanName`; a name already taken gets a number, nothing is ever overwritten; "Undo" deletes only files this run of the service wrote itself |
| Working folder of external subagents | Any existing path; the home folder when it does not exist; not limited to the workspace (section 17) |
| SSH hosts / WSL distributions | Hosts are checked against the allow-list of section 14; distribution names see section 3 |
| Cache of SSH remote reading | `<data folder>/ssh-remote/<first 12 hex digits of the host name's SHA-256>.json`; the host name itself is not in the file name |

## 5. Credentials and data

- Sign-ins saved for one-click switching are kept in the system's credential store: Windows Credential Manager (`zerog-agy:acct:<short hash>`, `zerog-agy:backup`), the macOS login Keychain, the Linux Secret Service (service `zerog-agy` everywhere); only on Linux without a keyring are they files (`~/.zerog/vault`, see section 10). The ZeroG service and its logs hold only short hashes and result codes.
- Account records keep only a short hash of the e-mail address and a masked e-mail address.
- Settings, indexes and other data files are written atomically (temporary file + rename) with mode 0600; writes to one file are queued, and on Windows a file held by another program is retried briefly.
- The diagnostics bundle has no conversations, prompts, e-mail addresses or credentials, and the home folder is replaced with `~` (tested).
- An account's proxy address (optional, per account) is stored in plain text in the account record `accounts.json`; when switching to that account it appears in Antigravity's launch arguments (`--proxy-server=`) and environment, and agy uses it when reading that account. The code checks the scheme (`http`, `https`, `socks5`, `socks5h`) and the characters, and rejects an address with a user name or password outright (it would otherwise be written in plain text to `accounts.json` and appear in the launch arguments), as for instance proxies (see section 15).
- Uninstall: removes the plugin (keeping a backup), restores the shortcuts (Windows) or deletes ZeroG's launcher (macOS), deletes the sign-ins ZeroG saved on each system, asks the tray helper to quit and deletes its files, and deletes the command-line launchers in `~/.zerog/bin`; it does not touch Antigravity's conversations, configuration, its own sign-in (or that of `agy`) or other plugins. Instances and the SSH sync log are kept (see [UNINSTALL.md](UNINSTALL.md)). What the uninstaller does **not** handle from v0.6: the Linux launcher `antigravity-zerog.desktop` (section 2), the proxy flags in shortcuts (section 18), sign-ins written to SSH hosts or WSL distributions and `~/.zerog/synced-settings.json` (section 19), and `.zerog/pasted/` in workspaces (section 21).
- The settings file `<data folder>/settings.json` (0600) holds the API keys of AI providers and the proxy's user name and password in plain text (sections 17 and 18). These two, like the shared folder, the device name and the list of SSH hosts to read, are "this computer's settings" (`LOCAL_SETTINGS`): exported settings, the automatic backups taken before an import (`<data folder>/settings-backups`, 10 at most) and settings synced through the shared folder or SSH never contain them, nor does the diagnostics bundle.
- Command-line usage (on by default): reads only `.json` / `.jsonl` / `.log` files in the local `~/.gemini/antigravity-cli`, `~/.gemini/agy`, `~/.gemini/antigravity/cli`, `~/.gemini/antigravity/logs` (and the folders listed in `ZEROG_CLI_USAGE_DIRS`), skipping file names containing `oauth`, `token`, `secret` or `credential`; 200 files in all, 4 levels deep, 16 MiB per file at most; it takes only usage numbers, model names, conversation ids and times, never prompts or replies, and uses no network.
- One-click switching on macOS and Linux is experimental: it follows how Antigravity stores its sign-in (the Keychain / keyring entry with service `gemini` and account `antigravity`, or `~/.gemini/jetski-standalone-oauth-token` without a keyring) and has been tested only with the Keychain, a keyring and a stand-in for Antigravity, not yet with a real Antigravity.
- Usage across devices (off by default): writes only the one file `ZeroG-usage/<random device id>.json` in the folder the user picks (atomically), with the contents described in the README; since v0.6.0, when the user clicks "Push settings", also `ZeroG-usage/settings-sync.json` (section 19); the device id is random and unrelated to the computer. Other devices' files are checked one by one (format, version, ≤ 64 MB, file name matching the device id, number ranges); a file that fails is skipped and named in Settings, and this computer's data is unaffected; a conversation already present on this computer is not counted twice. Deleting removes only this computer's own file and never touches other devices' files. The shared folder must be an existing, writable absolute path.
- Network: the full list for v0.6.2 is in section 23. In v0.5.0, ZeroG itself had only exchange rates (below) and in-app updates (section 8); two more were made by other programs, both only when the user opens or clicks something: Antigravity's CLI `agy` reading other accounts' quota (section 11), and the user's own `ssh` connecting to hosts the user picked (section 14). The command line, the MCP server and the tray icon connect only to `127.0.0.1`. Exchange rates: when the user clicks "Fetch now" or turns on the daily update (off by default), the service requests `https://api.frankfurter.dev/v1/latest?base=USD&symbols=<currency codes>` with a 10-second timeout; the answer is checked against its structure (base currency must be USD, date format, rates positive and ≤ 10⁶), and if anything fails the whole answer is discarded and the old rates stay (tested). The request carries no usage, account or device information.

- Agent rules (off by default): writes only `rules/zerog-progress-updates.md` and `rules/zerog-efficient-io.md` in ZeroG's own plugin folder (atomically). The plugin folder is recognised only in the sidecar Antigravity starts and only when the name in `~/.gemini/config/plugins/<folder>/plugin.json` is `zerog`; development builds and the standalone service never write. The files start with a `zerog: <rule>` mark, and only files carrying the mark are rewritten or deleted; another file with the same name is left as it is and pointed out in Settings. The rule text is fixed in the code, contains no user data, and states that it does not replace or skip any of Antigravity's approvals.

## 6. Third-party dependencies

- `pnpm audit` (2026-12-06): **No known vulnerabilities found**.
- Runtime code in the release package: the service bundles only `zod`; the interface bundles `react`, `react-dom` and `lucide-react`. Everything else is a development dependency and not in the package.
- The release package comes with SHA-256 sums, and the plugin folder with a per-file SHA-256 manifest that the installer checks file by file.

## 7. Known remaining risks

- The debug port has no authentication (see section 2).
- The release and installer packages (`.exe`, `.dmg`, `.deb`, `Install ZeroG.cmd` / `Install ZeroG.command` in the zip) carry no platform code signature (Authenticode / Apple notarisation): the first time one is opened, Windows SmartScreen or macOS Gatekeeper warns and the user must confirm by hand (see [INSTALL.md](INSTALL.md#packages)). ZeroG's own integrity rests on the SHA-256 manifests and the mandatory Ed25519 signature (sections 8 and 9). The macOS launcher is generated on the computer by `osacompile` and is not signed either (an app generated locally carries no quarantine attribute, so Gatekeeper does not stop it).
- The macOS parts (restart, launcher, the installer scripts' runtime fallback) are built on the system's standard tools and have unit tests, but have not yet been verified on a real Mac.
- In-app updates trust the GitHub repository, its release workflow and the signing key. Every build carries the public key, and a release without a valid signature is never installed: someone who gains write access to the repository or its releases but not the private key cannot make installed copies take their package (SHA-256 alone cannot do this, as the manifest and the package come from the same place). The private key is an encrypted GitHub Actions secret, so an account that can push `v*` tags and change the workflow can still get the workflow to sign for it: maintainer accounts need two-factor authentication, and `main` and `v*` tags need protection rules. A leaked key cannot be revoked; the only remedy is the rotation in section 9.
- The Homebrew cask uses `version :latest` + `sha256 :no_check` (it downloads a fixed file name, so no checksum can be written in advance): a first install through Homebrew relies only on the installer's per-file SHA-256 check against the manifest inside the package, which comes from the same place as the download. For more certainty, verify the signature yourself as described in INSTALL.md before installing. Later updates go through in-app updates and must be signed.
- The local token (section 13): a program running as the same user that can read `~/.zerog/endpoint.json` can call every ZeroG endpoint, including account switching (which closes and restarts Antigravity), SSH sync and starting or stopping instances; since v0.6 also running external subagents (any task text and working folder, section 17), writing sign-ins into WSL, pushing and pulling settings (section 19), and reading the AI providers' API keys and the proxy password in plain text through `GET /api/settings` (masking is applied only in `GET /api/ai/status` and `GET /api/proxy`). The `confirm: true` these endpoints require is just a field in the request and does not stop a program that holds the token. Only the MCP server `zerog-mcp` is read-only; the sidebar entry `zerog_panel` is not (section 20). As with the debug port (section 2), this does not protect against malicious programs running on this computer as the same user.
- The `zerog_api` tool of the sidebar entry can call every ZeroG endpoint. It is meant for the page only, not for agents, and that relies on Antigravity honouring the MCP Apps marker `visibility: ["app"]` (section 20). If the host does not honour it, agents can call it too.
- The task text of an external subagent is a command-line argument (section 17), so other users of the same computer can see it in the process list.
- A proxy with a password goes through a local relay (section 18): the relay on `127.0.0.1` asks for no authentication, so any program on this computer (including programs of other signed-in users) can use the proxy through it, and the proxy sees this user's account. The relay runs inside the ZeroG service and its port is picked at random every time the service starts; the ZeroG service starts and stops together with Antigravity, so the launch arguments, shortcuts and launchers always carry the port of the **previous** run of the service, where no relay is listening when Antigravity starts. Antigravity's requests through this proxy then fail (they do not fall back to a direct connection), and if another program on this computer holds that port, the requests go to it (HTTPS content stays protected by TLS).
- Previewing HTML files (section 21): the page is placed in a sandboxed iframe with no permissions (no scripts, no form submission, no access to Antigravity's page), but ZeroG neither rewrites the HTML nor adds a CSP of its own; whether images, stylesheets and other remote resources the page refers to load depends on the CSP of Antigravity's window. If they load, opening the preview connects to those addresses.
- Custom CSS is injected into Antigravity's window as is (only `</style` is escaped). It is not one of this computer's settings, so it comes in with an imported settings file, `settings-sync.json` in the shared folder and `synced-settings.json` on an SSH host (the current settings are backed up before applying). Whoever can write to these places can change how the window looks through CSS, or make the window connect to outside addresses with `url()`. Pull settings only from folders and hosts you trust.
- When previewing `.xlsx` / `.docx`, the ZIP reader limits each entry to 16 MiB after decompression, but the total limit is computed from the sizes the entries **declare**; a crafted file can make the ZeroG service use a lot of memory. This affects only files the user chooses to preview.
- Copies of sign-ins on disk: on Linux without a keyring, the sign-ins ZeroG saves are files in `~/.zerog/vault` readable only by the user (the same protection as Antigravity's own fallback file); while agy reads quota, a copy of that account's sign-in sits in `zerog-agy-*` in the system's temporary folder and is deleted right after, but it stays behind if the ZeroG service is killed at exactly that moment.
- On older macOS without `security -i`, a sign-in appears briefly on the `security` command line while it is written to the Keychain, where other processes on the same computer can see it.
- Account switching and automatic switching on macOS and Linux have been tested only with stand-ins (see section 5).

## 8. In-app updates (since v0.4.0)

| Item | What ZeroG does | Where |
|---|---|---|
| Source | Reads only `https://api.github.com/repos/<repository written at build time>/releases`; the repository name is fixed at build time and cannot be changed in Settings; no mirrors | `src/update/github.ts` |
| Download addresses | HTTPS only, host `github.com`, `api.github.com`, `objects.githubusercontent.com` or `release-assets.githubusercontent.com`; checked again after every redirect; loopback addresses only for end-to-end tests (`ZEROG_UPDATE_TEST_FEED`, only `127.0.0.1` / `localhost`) | `DOWNLOAD_HOSTS`, `download.ts` |
| Frequency | About 90 seconds after start, then at the interval (1 hour by default, longer ones selectable); ETag cache; exponential back-off on failure (from 5 minutes, up to 6 hours); respects GitHub's rate-limit reset time | `manager.ts` |
| Download | By default ZeroG first notifies and downloads only when the user clicks "Update now" ("Notify before downloading" is on by default); only with that turned off does it download in the background | `manager.ts` |
| Translated release notes (v0.6.1) | When the interface language is not English and the update card or the panel is about to show a version, ZeroG downloads that release's `release.json` once (≤ 1 MiB, the same host allow-list, at most once per version per run) and takes only the note texts in each language; the file is checked against its structure and its version must match, otherwise it is not used. This file is not verified separately: it is display text only, and installing still relies on the signed `SHA256SUMS.txt` | `loadHighlights` |
| Request contents | Only the headers GitHub's public API needs (`User-Agent: ZeroG-AGY-Toolkit-Updater`, `Accept`, `If-None-Match`); no account, device or usage | `github.ts` |
| Versions | SemVer 2.0 comparison; installs only newer versions (no downgrade); the stable channel takes no pre-releases; the version in the package's manifest must equal the release version | `semver.ts`, `select.ts`, `package.ts` |
| Integrity | `SHA256SUMS.txt` checks the archive; `SHA256SUMS.txt.sig` (Ed25519) must verify against the public key in the build, and a missing or wrong signature is refused (once `keys/update-signing.pub` is in the repository, every build carries the public key, see section 9); every file in the package is then checked against the SHA-256 in `zerog-manifest.json` | `verify.ts`, `package.ts` |
| Extraction | ZeroG's own strict ZIP reader: rejects absolute paths, `..`, backslashes, drive letters, symbolic links, duplicate names, encrypted entries, oversized entries and entries with an abnormal compression ratio (zip bombs), with a cap on the total | `zip.ts` (tested) |
| Writing | The new version goes into its own folder `sidecars/hub/app/<version>/`, never over the running version; the version pointer `active.json` is written atomically; before updating, the plugin folder and the data folder are backed up in full to `~/.zerog/backups` | `apply.ts`, `slots.ts` |
| Recovery | Every file is re-checked after writing; a new version that fails to load is rolled back on the spot; a crash after start gets two chances before rolling back; a failed self-check (panel and endpoints) rolls back automatically and restores the data backup; a version that was rolled back is never installed automatically again | `main.mjs` boot, `manager.ts` |
| Execution | Runs no script from the package; only asks Antigravity to restart ZeroG's own sidecar (`ManageSidecar` / `SIDECAR_ACTION_RESTART`, with the CSRF token the host hands out); never ends Antigravity or an agent | `src/platform/adapter.ts` |
| Temporary files | Downloads go to `~/.zerog/updates/<version>/` and are deleted when a check fails, the install completes or it is cancelled | `manager.ts` |
| Logs | The update log is redacted too; the update history stays on this computer | `logger.ts`, `history.ts` |

Release side (`.github/workflows/release.yml`): only `v*` tags trigger it. First come checks (any failure stops it immediately): the tag equals the version in `package.json`, the commit is on `main`, the repository in `package.json` is the one being released, no release with that name exists (published versions are never overwritten), and the signing key exists and matches the public key. Then the full test suite runs on three systems; the universal zip is built once, on Ubuntu (the build time is recorded in the package, so building on each system would give different bytes), and the Windows, macOS and Linux jobs each wrap that **same** zip into `.exe`, `.dmg` and `.deb` on their own system and try a one-off install from the installer package; finally `SHA256SUMS.txt` lists every file and is signed, and after publishing the release is downloaded again, every file checked with `sha256sum -c` and the signature verified against the public key with OpenSSL (not our own code). Ordinary commits produce no release, so no user is notified.

## 9. Release signing (Ed25519)

| Item | What ZeroG does | Where |
|---|---|---|
| What is signed | `SHA256SUMS.txt` lists every file in the release (the versioned zip, the zip with a fixed name, `.exe`, `.dmg`, `.deb`, `release.json`), and `SHA256SUMS.txt.sig` is its Ed25519 signature (Base64): one signature covers every file | `scripts/release.mjs` |
| Signing by default | With a public key configured (`keys/update-signing.pub`), no checksum list is written and the release fails without the private key `ZEROG_SIGNING_KEY`; the private key must match the public key (a random test message is signed with the private key and verified with the public key); the build in `dist` must carry the same public key; after writing, the list and the signature are verified again with the updater's own code | `release.mjs` |
| Rehearsal | `ZEROG_ALLOW_UNSIGNED=1` is only for local and CI rehearsals: a prominent warning, `release.json` says `"signed": false`, and such files must not be published (the release workflow does not set this variable). CI for pull requests needs no secret; the end-to-end test generates a one-off key pair every time, verifies the signature for real, and checks that a release without a signature cannot be installed and that one signed with another key is refused | `ci.yml`, `e2e-update.mjs` |
| Public key | `keys/update-signing.pub`, built into ZeroG (`ZEROG_UPDATE_PUBKEY` lets only test builds use another public key); `release.json` records the fingerprint of the signing public key as `signingKey` (SHA-256 of the SPKI) | `scripts/lib.mjs` |
| Keeping the private key | Exactly two copies: the repository's encrypted secret `ZEROG_SIGNING_KEY` (PEM) and one kept offline by the maintainer (never on a networked computer or in any repository). In the workflow only the `preflight` (pairing check) and `publish` (signing) jobs can reach it; the scripts never print the private key and no error message contains key material; `pnpm lint` refuses to commit any private key | `release.yml`, `scripts/lint.mjs` |
| Check after publishing | The whole release is downloaded again, `sha256sum -c`, then the signature is verified against the public key with OpenSSL | `release.yml` |

**Key rotation.** Installed copies trust only the public key they were built with, so a new public key can only reach them inside a release **signed with the old private key**:

1. Generate the new key pair offline: `openssl genpkey -algorithm ed25519 -out new-signing.pem`, `openssl pkey -in new-signing.pem -pubout -out keys/update-signing.pub`; rename the old public key to `keys/update-signing.previous.pub` and merge both into `main`.
2. Publish the next version with the secret still holding the old private key: as long as `keys/update-signing.previous.pub` exists, `release.mjs` signs with the old private key, checks against the old public key, and builds with the new public key; `release.json` records both `signingKey` (old) and `nextSigningKey` (new). Installed copies verify it with the old public key, and after updating trust only the new one.
3. Once that version is published, replace the secret `ZEROG_SIGNING_KEY` with the new private key and delete `keys/update-signing.previous.pub`; from the next version on, releases are signed with the new key; destroy the old private key (including the offline copy).
4. The updater looks only at the newest version: a copy that missed the rotation version and goes online later meets a release signed with the new key, the signature does not match and it refuses to install (the interface shows a signature error). So the rotation version should stay the newest one for a while; copies still not updated after that need one manual install from an installer package or the zip (the installer checks only the SHA-256 manifest inside the package, and the version installed carries the new public key).

A leaked private key can only be handled the same way: publish a rotation version as soon as possible, then replace the secret immediately. Until copies have installed the rotation version, whoever holds the old private key can still sign for them; there is no other way to revoke it.

## 10. Saved sign-ins and one-click switching (Windows, macOS, Linux)

| Item | What ZeroG does | Where |
|---|---|---|
| Antigravity's own sign-in | Windows: Credential Manager `gemini:antigravity`; macOS: login Keychain, service `gemini`, account `antigravity`; Linux: the entry of the same name in the Secret Service, or `~/.gemini/jetski-standalone-oauth-token` without a keyring. ZeroG rewrites it only when switching accounts | `account-vault.ts`, `vault-posix.ts` |
| Copies ZeroG saves | Windows: `zerog-agy:acct:<12 hex digits>`, `zerog-agy:backup`; macOS / Linux: service `zerog-agy`, accounts `acct:<12 hex digits>` and `backup`; on Linux without a keyring, files in `~/.zerog/vault` (folder 0700, files 0600, written atomically). `~/.zerog/vault` also holds an index of account ids only, so listing accounts reads no sign-in | `vault-posix.ts` |
| Calls | macOS uses `/usr/bin/security` (the same tool Antigravity uses, so switching brings no extra permission prompt), Linux uses `secret-tool`; values always go through standard input (for the exception on older macOS see section 7) | `Keychain`, `SecretService` |
| Switching order | Close Antigravity (Windows see section 3; macOS asks it to quit; Linux sends SIGTERM to the main process) → wait until it and the language server have exited, and abort without touching the sign-in if they do not → save the current sign-in as the backup and as that account's copy → write the chosen account's sign-in → read it back and check it is that account → start Antigravity again. If any step after the backup fails, the original sign-in is written back | `POSIX_SWITCH_SCRIPT`, `swapSignIn` |
| `agy`'s sign-in | When `~/.gemini/antigravity-cli` exists, switching also rewrites `antigravity-oauth-token` in it (0600); the folder is not created if it does not exist | `vault-posix.ts`, `account-vault.ts` |
| Switch log | Only the job id, the account's short hash, the steps (`saved`, `swapped`, `rolled-back` and so on) and a short error code; no sign-in content | `swapSignIn` |
| Proxy | When the chosen account has a proxy, Antigravity restarts with `--proxy-server=<proxy>` and with `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` set (how the address is stored: section 5) | `POSIX_SWITCH_SCRIPT`, `account-vault.ts` |

macOS and Linux are experimental (see section 5). Uninstalling deletes the copies ZeroG saved; Antigravity's own entries are left alone.

## 11. Reading other accounts' quota through agy (off by default)

Antigravity is signed in to one account at a time. The quota of the other accounts can be read through Antigravity's official CLI `agy` (`agy usage --json`, agy 1.5.22 or newer).

| Item | What ZeroG does | Where |
|---|---|---|
| Switch | Accounts → Background readings & automatic switching, off by default; every 15 minutes to 6 hours; each account also has a "Read quota" button; one account at a time | `src/server/agy-quota.ts` |
| Finding agy | `ZEROG_AGY_BIN`, agy's installer folder, `PATH`; `agy --version` runs first to check the version | `findAgy` |
| Isolation | Every reading gets a new temporary folder (`zerog-agy-*` in the system's temporary folder) as agy's home, holding only that account's saved sign-in (0600); `HOME`, `USERPROFILE`, `TMP` / `TEMP` / `TMPDIR` and `GEMINI_HOME` all point to it; `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` (only the sign-in in that file), `AGY_CLI_NONINTERACTIVE_HEADLESS=1`, `AGY_CLI_DISABLE_AUTO_UPDATE=true`; `ELECTRON_*`, `ANTIGRAVITY_*`, `ZEROG_*`, `VSCODE_*` (the Sidecar token is among them) are removed, as are `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, `AGY_ADC_AUTH`, `GOOGLE_GEMINI_BASE_URL` and `CLOUD_CODE_URL`; afterwards (success or failure) the whole folder is deleted | `agyEnv` |
| Identity check | A reading counts only when agy's log shows it used the sign-in in the file and that the e-mail address signed in is that account's; otherwise it is recorded as `identity-mismatch` and not stored | `agy-quota.ts` |
| Renewed tokens | The sign-in agy renewed is written back to ZeroG's saved copy, only if the file still holds the same account | `importRenewed` |
| Network | Made by agy: it connects to Google with Antigravity's own client identity to read the quota, through the account's proxy when one is set. ZeroG holds no OAuth client secret and does not connect to Google itself | `agyEnv` |
| Display | Readings are marked "through agy" with the time they were read; failures show the reason | |

## 12. Suggestions and automatic switching on low quota

| Item | What ZeroG does | Where |
|---|---|---|
| Trigger | A quota group of the signed-in account drops below the threshold (5 / 10 / 20 / 30 %, 10 % by default) | `src/server/auto-switch.ts` |
| Candidates | Accounts with a saved, still valid sign-in and at least 20 percentage points more than the threshold left in the same quota group; a quota window whose reset time has passed counts as full | `MARGIN` |
| Suggest (default) | A system notification (shown through Antigravity's window) and a banner in the panel with a one-click switch; once per low-quota episode; never switches | |
| Automatic | Switches only while no task runs; at most once every 30 minutes; uses only readings from the last 24 hours; the switch is as in section 10 (Antigravity closes and starts again) | `AUTO_GAP_MS`, `AUTO_MAX_AGE_MS` |
| Do nothing | Nothing happens | |

Automatic switching rewrites Antigravity's sign-in, so it happens only after the user sets the mode to "Automatic"; on macOS and Linux it is experimental, like switching.

## 13. The local token, the command line `zerog` and the MCP server `zerog-mcp`

| Item | What ZeroG does | Where |
|---|---|---|
| `~/.zerog/endpoint.json` | Port, token (32 random bytes in hex, new on every start), process id, version and runtime path; 0600 on POSIX (on Windows it inherits the permissions of the user folder), written atomically, deleted when the service stops. Written only by the sidecar Antigravity starts; development builds, smoke tests and the standalone service never write it | `src/server/endpoint-file.ts`, `main.ts` |
| Authentication | `Authorization: Bearer <token>`, accepted only from loopback addresses, compared in constant time | `http.ts` |
| Scope | Like the Sidecar token, the token can call every `/api/*`, including account switching, SSH sync and starting or stopping instances, and since v0.6 external subagents, WSL and reading keys in plain text (section 7). **Any program running as the same user that can read this file can do this**; the sidebar entry `zerog_panel` uses this token too (section 20) | |
| `zerog` | `status`, `quota`, `accounts`, `usage` and `tasks` are read-only; `zerog switch <account>` without `--yes` only shows what would happen and switches only with it; it does not switch while a task runs unless `--force` is added too | `src/cli/zerog.ts` |
| `zerog-mcp` | Only five tools (`zerog_status`, `zerog_quota`, `zerog_accounts`, `zerog_usage`, `zerog_tasks`), all marked read-only, sending only GET requests; no switching or any other write | `src/cli/mcp.ts` |
| Launchers | `zerog` and `zerog-mcp` in `~/.zerog/bin` (`.cmd` on Windows, plus `.mjs`), rewritten on every start of the service to point at the running version, started with ZeroG's own runtime | `src/server/cli-shims.ts` |
| MCP configuration | ZeroG never changes the MCP configuration of Antigravity or any other program; Settings → Agent → Command line & MCP only shows the paths and a configuration snippet for the user to copy. Since v0.6.0 ZeroG's plugin folder carries its own `mcp_config.json`, which declares only the sidebar entry's server (section 20) and is installed and removed with the plugin | `cli-shims.ts`, `plugin/mcp_config.json` |
| Network | Connects only to `127.0.0.1` on this computer | `src/cli/client.ts` |

## 14. Syncing a sign-in to SSH hosts

Writes a saved sign-in to a remote machine used with Remote-SSH. The remote Antigravity server has no system keyring; its sign-in is in `~/.gemini/jetski-standalone-oauth-token`.

| Item | What ZeroG does | Where |
|---|---|---|
| Hosts | The list comes from `~/.ssh/config` and the files it `Include`s (up to 16 levels, 128 files), or `[user@]host[:port]` can be typed; host names accept only letters, digits and `._-` (IPv6 addresses in square brackets), cannot start with `-` or `.`, and are checked before being handed to ssh | `src/server/ssh-sync.ts` |
| Connection | The user's own `ssh`: `-T -o BatchMode=yes -o ConnectTimeout=10 -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes -o PermitLocalCommand=no [-p port] -- <host> sh -s`. With BatchMode ssh never asks for a password, so only keys or ssh-agent work; ssh refuses an unknown or changed host key (unless the user's own ssh configuration says otherwise), and ZeroG suggests connecting once in a terminal to check it. ssh's environment drops `ANTIGRAVITY_*`, `ZEROG_*`, `ELECTRON_*` (the Sidecar token is among them), so `SendEnv` cannot carry them either; 60-second timeout; one operation per host at a time | `sshArgs`, `sshEnv` |
| Transfer | A fixed POSIX `sh` script goes through standard input, followed by the base64-encoded sign-in; the sign-in appears on no command line (neither here nor remotely); nothing runs remotely before the last line has arrived; ZeroG reads back only one line `ZEROG-SSH {json}`, and anything that looks like a token is removed from error messages it returns | `REMOTE_SCRIPT`, `remoteInput` |
| Remote writing | `umask 077`; `~/.gemini` set to 0700 and the file to 0600, written to a temporary file and then renamed; when the existing file differs from the new sign-in it is kept as `.zerog-bak` first; `agy`'s sign-in (`~/.gemini/antigravity-cli/antigravity-oauth-token`) is written only when the user ticks it | `REMOTE_SCRIPT` |
| Restore / stop | "Restore backup" writes `.zerog-bak` back; "Stop remote server" finds the user's own Antigravity server and language server with `pgrep -u <own uid>` and sends SIGTERM | `REMOTE_SCRIPT` |
| Confirmation | Writing, restoring and stopping all require `confirm: true` in the request, and the interface asks the user to confirm every time | `src/server/ssh-routes.ts` |
| Log | `~/.zerog/ssh-sync.json`: time, operation, host, the account's short hash, result and error code; never a sign-in | `SshSyncLogEntry` |
| Network | Made by `ssh`, only to the host the user picked | |

## 15. Instances

| Item | What ZeroG does | Where |
|---|---|---|
| Record | `~/.zerog/instances.json`: name, data folder, folder to open at start, proxy, extra arguments; no sign-in; 20 at most | `src/server/instances.ts` |
| Data folder | `~/.zerog/instances/<id>` by default, passed to Antigravity as `--user-data-dir`; it cannot be or contain Antigravity's own configuration folder, cannot overlap another instance's folder, and cannot be inside `.trash-*` | `instances.ts` |
| Extra arguments | Only `--flag` / `--flag=value`, 8 at most, without line breaks or double quotes; `--user-data-dir`, `--type`, `--inspect*`, `--remote-debugging-address`, `--remote-allow-origins` and `--disable-web-security` are refused (they would open the debug port beyond loopback, allow any web origin to debug, open the Node debugger or turn off the same-origin policy) | `BLOCKED_FLAGS` |
| Proxy | `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY`, `NO_PROXY`; an address with a user name or password is refused outright (it would otherwise be written in plain text to `instances.json`), and it cannot carry a path, query or fragment | `cleanProxyUrl` |
| Start / stop | Argument arrays, started detached; stopping targets only Antigravity processes running with that instance's data folder: on Windows their main window is asked to close, on macOS / Linux they get SIGTERM (unsaved changes prompt as usual); Antigravity itself (the default instance without `--user-data-dir`) is never started or stopped here | `instances.ts` |
| Delete | Deletes the record; when the user asks, the data folder is renamed to `~/.zerog/instances/.trash-<time>-<id>`, only folders inside `~/.zerog/instances` are moved and folders elsewhere never; nothing is deleted outright | `remove` |
| Accounts | Since Antigravity 2.6 the Google sign-in is in the system's credential store, so all instances share one account: instances separate projects and settings, not accounts | |

## 16. Tray / menu bar icon (off by default)

| Item | What ZeroG does | Where |
|---|---|---|
| Switch | Settings → Appearance → Notifications → "Tray / menu bar icon", off by default; only the sidecar Antigravity starts launches it, development builds and the standalone service never do | `src/tray/manager.ts`, `main.ts` |
| Helper process | Windows: a PowerShell script (NotifyIcon); macOS: a menu bar program in `osascript -l JavaScript`; Linux: `yad` (switching from the menu also needs `curl`). The script text is fixed in the code and written to `~/.zerog/tray/`; it runs as a separate process (on Windows started through Explorer, elsewhere in its own session) without Antigravity's and ZeroG's environment variables; it keeps running after Antigravity closes and shows the last data | `src/tray/{manager,win,mac,linux}.ts` |
| Data shown | `~/.zerog/tray-state.json` (0600): account labels (the user's note or the masked e-mail address), account short hashes, plan, quota fractions and reset times, today's usage and estimated cost, Antigravity's path and launch arguments, interface texts (18 languages); no token or sign-in. Control characters and bidirectional override characters are removed from the texts first | `src/tray/state.ts` |
| Other files | `~/.zerog/tray/`: `helper.json` (process id and heartbeat written by the helper), `stop` (ZeroG asks it to quit), `quit.json` (the user chose "Quit tray"), the helper script (the helper quits when the script is deleted); on Linux also `linux.txt` (the menu texts ZeroG laid out) | `manager.ts` |
| Network | None of its own. "Switch to" sends a request to ZeroG on `127.0.0.1` with the token from `endpoint.json`, available only while ZeroG runs, otherwise the switch items are greyed out; the token is not logged | `win.ts`, `mac.ts`, `linux.ts` |
| Open Antigravity | Starts Antigravity's own executable (its app on macOS), with `--remote-debugging-port=0` only when enhanced mode is in use; arguments only in `--flag` form | `state.ts` |
| Quit | Turning the setting off makes ZeroG ask the helper to quit; "Quit tray" closes it until the setting is turned on again or ZeroG next starts | `manager.ts` |
| Uninstall | Asks the helper to quit, deletes `~/.zerog/tray`, `~/.zerog/tray-state.json` and the launchers in `~/.zerog/bin`; `~/.zerog/backups` is kept | `src/installer/lib.ts` `removeCompanions` |

## 17. AI helpers, custom model providers and external subagents (v0.6.0, off by default)

The AI helpers send text from Antigravity's window to model providers the user configures. By default there is no provider and all four features are off, so nothing is sent until the user sets one up.

| Item | What ZeroG does | Where |
|---|---|---|
| Providers | Added by the user, 20 at most; protocols OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and Gemini `generateContent`; with the address left empty, `api.openai.com`, `api.anthropic.com` or `generativelanguage.googleapis.com`; an address entered must start with `http://` or `https://` (`http://` is meant for model servers on this computer or the local network; the key then travels unencrypted) | `src/server/ai-client.ts`, `store/settings.ts` |
| Keys | Only in request headers: `Authorization: Bearer` (both OpenAI protocols), `x-api-key` (Anthropic), `x-goog-api-key` (Gemini), never in the URL; stored in plain text in `settings.json` (0600) as one of this computer's settings, so never in exports, backups, sync or the diagnostics bundle (section 5); the Settings page receives only masked keys (first 4 + `•••` + last 4, fully masked at 8 characters or fewer), and saving with an empty or masked value keeps the existing key; log masking in section 1 | `maskApiKey`, `ai-routes.ts` |
| What is sent | Thinking translation: every expanded thinking block in the window (≥ 20 characters, once per block, up to 12,000 characters); title translation: conversation titles in the sidebar that look like another script (≤ 300 characters, up to 4 at once); Tab completion: 550 milliseconds after typing stops, the last 1,200 characters of the draft and the conversation title (when the draft has ≥ 8 characters); prompt enhancement: the whole draft when the user clicks the button (≤ 8,000 characters). The first three send **automatically** once turned on, the last only on a click | `src/native/enhance-runtime.ts`, `AiHelperService` |
| Requests and replies | One POST per request, 8–30-second timeouts; replies are put into the window only as text (`textContent`), never as HTML; translations are cached in memory only (400 at most); error messages bring back at most 200 characters | `callProvider` |
| Where the switches are checked | Only in the window. The service's `/api/ai/translate`, `/api/ai/complete` and `/api/ai/enhance-prompt` do not look at the four switches: as long as one provider is enabled, a program holding the token can use it through them (section 7) | `ai-routes.ts` |
| Test connection | The Settings page sends `Reply with OK only.` to a saved provider, 12-second timeout. The endpoint also accepts an unsaved configuration: when its id matches a saved provider and its key is a masked value, the saved key is sent to the address in the request | `POST /api/ai/test` |
| External subagents: trigger | Only when the user clicks "Run" in Settings → AI; no confirmation dialog. The window has a matching entry point, but the v0.6.2 window code does not use it | `ui/src/pages/settings-ai.tsx` |
| External subagents: finding the programs | `ZEROG_CODEX_BIN` / `ZEROG_CLAUDE_BIN`, then `PATH`, then common install folders (Windows `%APPDATA%\npm`, `%LOCALAPPDATA%\Programs\<name>`; other systems `~/.local/bin`, `~/.npm-global/bin`, `/opt/homebrew/bin`, `/usr/local/bin`); on Windows `.cmd` is tried before `.exe` in each folder | `findBinary` |
| External subagents: running | `codex exec --skip-git-repo-check <task>` or `claude -p <task> --output-format text` (section 3); the working folder is the existing path the user entered, else the home folder; output up to 512 KiB, 10-minute timeout, can be cancelled. ZeroG neither adds nor removes any permission flags of these programs: which files they may read or write and whether they may use the network is decided by their own defaults and the user's configuration | `external-agent.ts` |
| External subagents: Windows | Current Node.js cannot start a `.cmd` file without a shell (it fails with `EINVAL`), and `codex` / `claude` installed with npm are exactly `.cmd` files on Windows: then the run fails at once and nothing is executed. It works only when an `.exe` is found (or the two variables above point to an `.exe`) | `findBinary` |
| External subagents: through a custom provider | The task goes to the chosen provider (up to 4,096 output tokens, 60 seconds) | |
| External subagents: records | The last 50 runs, in memory only (first 400 characters of the task, the output), gone when the service restarts; the log holds only the target, id and result (plus the provider name for provider runs) | `ExternalSubagentManager` |

## 18. Standalone global proxy (v0.6.0, off by default)

Lets Antigravity go online through a proxy the user names, with no system-wide TUN. What ZeroG does is add launch arguments to Antigravity; the ZeroG service's own requests do not use this proxy.

| Item | What ZeroG does | Where |
|---|---|---|
| Address | `http://`, `https://`, `socks5://`, `socks5h://`, with a host, without whitespace, quotes, NUL or line breaks, ≤ 500 characters; one of this computer's settings (section 5) | `store/settings.ts` |
| Proxy without a password | Handed to Antigravity as `--proxy-server=<address>`: when ZeroG restarts it into enhanced mode, in Windows shortcuts, in the macOS / Linux launchers, and in the manual start command shown in the interface | `buildLaunchFlags` |
| Proxy with a user name and password | The credentials stay out of launch arguments: the ZeroG service opens a forwarding proxy (HTTP and CONNECT) on a random port on `127.0.0.1`, Antigravity's `--proxy-server` points to it, and it connects upstream with the credentials (`Proxy-Authorization: Basic` for HTTP proxies, RFC 1929 user name and password for SOCKS5; an `https://` upstream uses TLS with certificate checks); a `Proxy-Authorization` sent by the client is removed. If the relay fails to start, no proxy argument is added and Antigravity connects directly | `src/server/proxy-relay.ts` |
| Limits of the relay | No authentication; the port changes every time the service starts, so the port in the launch arguments is always out of date (section 7) | `ProxyRelay` |
| Masking | Logs, `GET /api/proxy` and the interface show `user:•••@host:port`; plain text only in `settings.json` and `GET /api/settings` | `maskProxyUrl` |
| Force HTTP/1.1 | Adds `--disable-http2`; when ZeroG itself starts Antigravity (restart, macOS / Linux launchers) it also sets `GODEBUG=http2client=0`. Windows shortcuts cannot carry environment variables, so they get only the former | `FORCE_HTTP1_FLAG`, `launchEnv` |
| Scope | ZeroG adds only the launch arguments above and `GODEBUG`, and sets no `HTTPS_PROXY` or similar environment variables; whether Antigravity's language server and other child processes use this proxy is up to Antigravity. The ZeroG service's own requests (updates, exchange rates, AI providers) do not use this proxy and connect directly (`NODE_USE_ENV_PROXY=0` in the sidecar's environment) | `proxy.ts`, `plugin/sidecars/hub/sidecar.json` |
| Detection | When the user clicks: reads `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` (with credentials removed), on macOS the system proxy (`scutil --proxy`), and probes 14 common proxy ports on `127.0.0.1` (250 milliseconds each); connects only to this computer | `detectLocalProxies` |
| Test connection | When the user clicks: first a TCP connection to the proxy (3 seconds), then through the proxy to `https://www.googleapis.com/generate_204` (certificate checked, `User-Agent: ZeroG-ProxyCheck`, 8 seconds in all); the target is fixed and the endpoint accepts no other; an address not yet saved can be tested | `testProxy` |
| Windows shortcuts | Arguments are added only to shortcuts that do not have `--remote-debugging-port=0` yet (the proxy arguments along with it): a shortcut already in enhanced mode does not get the proxy arguments added, and changing the proxy later does not update it. Restoring removes only `--remote-debugging-port=0`; the proxy arguments and `--disable-http2` stay in the shortcut | `ShortcutManager` |

## 19. SSH remote reading, settings sync across devices and WSL2 (v0.6.0)

Beyond the SSH sign-in sync of section 14, v0.6.0 adds reading conversations and usage from SSH hosts, syncing settings between devices, and writing sign-ins into this computer's WSL2 distributions.

| Item | What ZeroG does | Where |
|---|---|---|
| Which hosts are read | Only hosts the user added to the "SSH usage hosts" list (20 at most, checked as in section 14; one of this computer's settings); connections only when the user clicks "Pull" or "Pull all", never on a schedule | `src/server/ssh-remote.ts`, `ssh-routes.ts` |
| Connection | The same `ssh` arguments and environment as section 14; a fixed `sh` + `python3` script sent through standard input; 35-second timeout, output up to 1 MiB | `REMOTE_INSPECT_SCRIPT` |
| What happens remotely | Read-only: takes the language server's port and CSRF token from the newest 4 files in the remote `~/.gemini/antigravity/daemon/`, and asks the language server on the remote `127.0.0.1` for the conversation list and per-call usage (over HTTPS without certificate checks: it is the language server's local certificate, and the connection never leaves the remote host); the CSRF token is used only remotely and never sent back. When the language server is not running, it only lists the conversation folders under `brain/` and the titles in `annotations/`, with no usage. Nothing is written remotely; without `python3` it reports only that | `REMOTE_INSPECT_SCRIPT` |
| What comes back | One line `ZEROG-REMOTE {json}`: up to 80 conversations (id, first 200 characters of the title, workspace folder name, status, step count, modification time) and per call the model, token counts and context use; no conversation content, prompts or sign-ins | |
| Local cache | `<data folder>/ssh-remote/<host name hash>.json` (section 4), written atomically; v0.6.2 has no interface or endpoint to delete it, and the file stays after the host is removed from the list | |
| Settings sync: shared folder | When the user clicks "Push settings", the exported settings are written as `ZeroG-usage/settings-sync.json`; "Pull settings" reads that file and applies it at once (the interface shows no preview first), backing up the current settings before applying | `usage-share.ts`, `routes.ts` |
| Settings sync: SSH | Push: the exported settings travel base64-encoded in a variable of a fixed script through standard input, and the remote side writes `~/.zerog/synced-settings.json` (folder 0700, file 0600, written to a temporary file and renamed); pull: reads that file back and backs up the current settings before applying. The endpoints require `confirm: true` for push and `apply: true` for pull, but the interface sends them on the first click with no further confirmation | `REMOTE_SETTINGS_SCRIPT` |
| Checks on import | Whether from a file, the shared folder or SSH, every item is checked against the settings structure and items that fail are skipped; this computer's settings (including AI keys and the proxy) are never exported or imported. Custom CSS is among the items that can be imported (section 7) | `planImport` |
| WSL2: discovery | Windows only: while Settings → Sharing is open, `wsl.exe --list --verbose` runs every 60 seconds | `src/platform/wsl.ts` |
| WSL2: write sign-in / restore / stop | When the user clicks a button, `wsl.exe -d <distribution> -- sh -s` runs; the script is the same fixed text as SSH sign-in sync (section 14), the sign-in goes base64-encoded through standard input and appears on no command line; the same writing rules (`umask 077`, 0600, `.zerog-bak`); 20-second timeout; by default the signed-in account is written. The endpoints require `confirm: true`, but the interface sends it on the first click with no confirmation dialog. The "Restart server" button actually only stops the user's own Antigravity server in WSL (SIGTERM), like "Stop remote server" in section 14 | `wsl-routes.ts` |
| WSL2: environment | `wsl.exe` inherits the ZeroG service's environment; which variables reach Linux is decided by Windows' `WSLENV` | `runWslRaw` |
| Running inside WSL | When ZeroG itself runs inside WSL it reads only `/etc/resolv.conf` (to find the Windows host's address) and `DISPLAY` / `WAYLAND_DISPLAY` | `inspectWsl` |
| Network | SSH connections are made by `ssh`, only to hosts the user picked; the shared folder and WSL use no network (if a cloud drive syncs the shared folder, that is the cloud drive program's doing) | |

## 20. The sidebar entry `zerog_panel` (MCP App, v0.6.0)

The plugin carries its own MCP server, which puts a ZeroG entry in Antigravity's left sidebar; it opens the same interface as the panel.

| Item | What ZeroG does | Where |
|---|---|---|
| Start | The plugin's `mcp_config.json` makes Antigravity run `sidecars/hub/mcp-app.mjs` with the command `node` (the `node` Antigravity finds when it starts MCP servers, usually the one on `PATH`); it follows `active.json` (read-only) to `bin/zerog-mcp-app.mjs` of the version in use | `plugin/mcp_config.json`, `src/loader/mcp-app.ts` |
| Tools | `open_zerog`: visible to the model, marked read-only, returns only "opened" and the page route, and carries Antigravity's global entry point declaration. `zerog_api`: marked for the page only (`_meta.ui.visibility: ["app"]`); the model does not see it provided Antigravity honours that marker | `src/cli/mcp-app.ts` |
| Page | The resource `ui://zerog/panel.html` (`text/html;profile=mcp-app`), shown by Antigravity in its own sandbox; the content is ZeroG's interface (script and styles inlined) and loads no remote resources | `buildAppHtml` |
| API bridge | The page reaches ZeroG through `zerog_api`: the path must start with `/api/` (or be `locales/<language>.json`), and paths with `..`, backslashes, NUL, line breaks or over 2048 characters are refused; methods GET / POST / PUT / PATCH / DELETE only; body ≤ 512 KiB; 20-second timeout. The token is read from `~/.zerog/endpoint.json` on every call and sent as `Authorization: Bearer` to `127.0.0.1`; the page gets only the status code, content type and body, and the token never enters the page | `normalizeBridgePath`, `forwardApi` |
| Rights | The same as the local token: every `/api/*`, including writes and `GET /api/settings` (section 7). This differs from the read-only `zerog-mcp` (section 13) | |
| Messages | The page and Antigravity talk through `postMessage`; messages are sent with target origin `*`, and the origin of received messages is not checked | bridge script |
| When ZeroG is not running | Returns 503 and the page says so; this MCP process opens no port and uses no network itself | |

## 21. File actions, offline preview and other features in the window (v0.6.0, enhanced mode)

These features run in Antigravity's window (section 2); requests reach the ZeroG service through a channel bound only in ZeroG's isolated world, which the page's own scripts cannot call.

| Item | What ZeroG does | Where |
|---|---|---|
| Show in folder | Windows `explorer.exe /select,"<path>"`, macOS `open -R`, Linux opens the containing folder with `xdg-open`; it only shows the file and runs nothing | `src/server/reveal.ts` |
| Open in the default app | Windows `explorer.exe <path>`, macOS `open`, Linux `xdg-open`: the same as double-clicking in the file manager, **which for executables, scripts and shortcuts means running them**; no filter by extension | `openInDefaultApp` |
| Paths | Both accept only existing absolute paths (sections 3 and 4), not limited to the workspace | `revealablePath` |
| Copy | Uses the window's own clipboard API first, and the system tools (section 3) only when that fails | `copyToClipboard` |
| Offline preview | `.csv`, `.tsv`, `.xlsx`, `.docx`, `.html`, `.htm`, files ≤ 16 MiB; parsed inside the ZeroG service with no network and no other program. Tables: up to 10 sheets, 500 rows × 60 columns each; `.docx`: up to 400 paragraphs; all shown as plain text (`textContent`); `.xlsx` / `.docx` go through ZeroG's own ZIP reader (the issue with its total limit is in section 7). HTML up to 2 MiB, put as is into an iframe with `sandbox=""` (`srcdoc`): no scripts, no form submission, no new windows, no access to Antigravity's page; remote resources see section 7 | `src/core/file-preview.ts`, `enhance-runtime.ts` |
| Preview endpoint | Also available as `GET /api/preview?path=` (token required), accepting the same 6 extensions only | `routes.ts` |
| Paste as file (off by default) | Where it writes: section 4; text up to 5 million characters, files about 5 MB (base64 up to 7 million characters) | `native-services.ts` |
| Switching git branches | Only in the conversation's workspace, listing only local branches; how it is called: section 3 | `switchGitBranch` |
| Opening a dropped folder | Only when the user drops a folder onto the window; how it is started: section 3 | `openProject` |

## 22. The check after an Antigravity update, and the extension registry (v0.6.0)

Every Antigravity update can change the data ZeroG reads. When ZeroG finds a new Antigravity version, it runs a read-only check on its own.

| Item | What ZeroG does | Where |
|---|---|---|
| When | 20 seconds after the service starts, then Antigravity's version is looked at every 10 minutes; each version not yet checked is checked once, and a failed check is retried after 1 hour; it can also be run by hand in Settings | `src/server/host-check.ts`, `POST /api/compat/check` |
| What is checked | Read-only: whether the language server's read-only calls and sign-in status can still be parsed; whether the `brain` folder exists and the first 256 KiB of the transcript of the first of the 10 newest conversations that has one can be parsed; whether `~/.gemini/config/plugins` exists; whether ZeroG can tell which account is signed in (compared on this computer, nothing is sent); on Windows, whether the scope file next to the sign-in exists | `runHostCheck` |
| Results | Written to the compatibility record in the data folder, each detail ≤ 240 characters, shown in Settings and in the diagnostics; no network, nothing reported anywhere | `CompatLog` |
| Effect on account switching | On an Antigravity version that is neither on the verified list nor passed the check on this computer, a manual switch needs one more confirmation from the user (recorded once per version); automatic switching (section 12) does not switch on such a version | `account-switch.ts` |
| Maintainers' recording tool | `pnpm compat:scan --save` runs only on a maintainer's own computer and stores Antigravity's answers as test samples: only the fields ZeroG reads are kept, and e-mail addresses, pictures, titles, summaries, workspace names, query text and the like are replaced with `redacted` | `src/host/record.ts` |
| Extension registry | `GET /api/extensions/registry` (token required) reads, in order, `<data folder>/extensions-registry.json` and the plugin's own `plugins/registry.json`, checks each against the structure and uses the first that passes; when none does it returns only the conventions with an empty list. It reads local files only, uses no network, and downloads or runs no extension | `routes.ts`, `src/shared/extensions.ts` |
| Living with other extensions | The enhancement runtime skips changes inside `[data-zg-ext-root]` and a few other known plugin roots, and the translation runtime does not translate them (see [EXTENSIONS.md](EXTENSIONS.md)) | `src/native/enhance.ts` |

## 23. Every network connection (v0.6.2)

ZeroG has no telemetry or usage reporting. The table lists every network connection v0.6.2 can make (including those made by other programs ZeroG starts).

| Connection | When (default) | To where |
|---|---|---|
| Update check | About 90 seconds after start, then hourly (on by default, can be turned off) | `api.github.com` |
| Update download | When the user clicks "Update now"; in the background once "Notify before downloading" is turned off (not by default) | `github.com`, redirecting to `objects.githubusercontent.com` / `release-assets.githubusercontent.com` |
| Translated release notes | Automatically when a non-English interface shows the notes of a new version, once per version per run (only while update checks are on) | As above |
| Exchange rates | When the user clicks "Fetch now", or with the daily update turned on (off by default) | `api.frankfurter.dev` |
| AI providers | Once a provider is configured: thinking translation, title translation and Tab completion send automatically when turned on; prompt enhancement, test connection and subagents through a provider on a click (by default no provider, all off) | The address the user entered; when empty `api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com` |
| External subagents `codex` / `claude` | When the user clicks "Run" | Decided by those programs |
| Quota through `agy` | When the user clicks, or with background readings turned on (off by default) | agy connects to Google (section 11) |
| `ssh` | When the user clicks: sign-in sync, remote reading, settings push and pull | Hosts the user picked |
| Proxy test | When the user clicks "Test" | The user's proxy, and through it `www.googleapis.com:443` |
| Proxy relay | While the global proxy is on and has a user name and password (off by default) | The user's upstream proxy, forwarding the requests Antigravity hands to the relay |
| Proxy detection | When the user clicks "Detect" | Only 14 ports on this computer's `127.0.0.1` |
| Loopback | Always | `127.0.0.1`: Antigravity's language server, the debug port (enhanced mode), ZeroG's own service (command line, MCP, tray, sidebar entry) |
| Remote resources loaded by Antigravity's window | When previewing HTML that refers to remote resources, or with `url()` / `@import` in custom CSS (section 7) | The addresses in the file or the CSS, requested by Antigravity's window |

No network: the shared folder (only reads and writes a local folder), WSL2, the check after an Antigravity update, the extension registry, the diagnostics bundle, command-line usage, and parsing for offline preview. The ZeroG service's own requests do not go through the global proxy (section 18).
