# Compatibility

ZeroG says exactly how well each system is tested. The same level is shown by the installer's doctor (`support: …`) and in Settings → Diagnostics.

| Level | Meaning |
|---|---|
| **Verified** | Run day to day with a real Antigravity by the maintainers. |
| **CI** | The installer, the in-app updater (end to end, with real builds and restarts) and the ZeroG service are tested on this system in GitHub Actions on every change. Not yet run with a real Antigravity there. |
| **Experimental** | Implemented for this system and expected to work, but not tested. Reports are welcome. |
| **Unsupported** | Known not to work. |

## Systems

| System | Level | Notes |
|---|---|---|
| Windows 11 x64 | **Verified** | Antigravity 2.38.0. Also tested in CI (`windows-latest`). |
| Windows 10 x64 | **CI** | Windows Server 2022 runner (same code base as Windows 10 21H2), weekly. |
| Windows on ARM | Experimental | |
| macOS 11+ on Apple Silicon | **CI** | `macos-latest` runner (arm64). Not yet run with Antigravity on a Mac. |
| macOS 11+ on Intel | Experimental | No Intel runner in CI. |
| Ubuntu 22.04 / 24.04 LTS, x64 | **CI** | `ubuntu-24.04` on every change, `ubuntu-22.04` weekly. Not yet run with Antigravity for Linux. |
| Other Linux distributions, Linux on ARM | Experimental | Needs a desktop session for Antigravity. |
| WSL2 | Experimental | Scenario detection and `--target windows / linux` are implemented; not tested on a WSL2 machine yet. |
| WSL1, Windows 7/8, macOS 10.15 and older | Unsupported | |

### Antigravity

| Version | Status |
|---|---|
| 2.38.0 | Verified (Windows 11). |
| 2.39.0 | Scanned on Windows 11: `pnpm compat:scan` found everything ZeroG uses, the host check passed, and the recorded answers pass the fixture tests. Not yet used day to day; account switching runs on it because its host check passed. |
| 2.40.0 | Use ZeroG 0.6.11 or later for translation and enhancements on HTTP windows. On Windows 11 we checked the live Simplified Chinese home screen, window matching, host responses and fixture replay. Account switching still requires the host check on each installation. |
| 2.40.1 | Nothing in ZeroG had to change: 0.6.12 works on it. On Windows 11 the scan found every window part, method and enum value ZeroG uses and no new interface text, and we checked the live Simplified Chinese home screen, window matching, the host check and fixture replay. The conversation view has not yet been checked live. |
| 2.41.1 | On Windows 11 the scan found all required window parts, methods and enum values. Live window matching, the host check and fixture replay passed. The scanner now reads versioned scripts and styles and the separate English message catalog. Switching still depends on the host check on each installation. |
| Later 2.x | Expected to work. After an Antigravity update ZeroG checks the new version by itself (see [When Antigravity updates](#when-antigravity-updates)); components that depend on a missing element turn themselves off instead of breaking the window. |
| Before 2.38 | Not supported. |

### Runtime

| | |
|---|---|
| Node.js 22.13+ and 24 | CI runs every test on both. |
| Antigravity's bundled runtime | Antigravity starts the ZeroG service with its own runtime (verified on Windows). The installers use it when Node.js is missing: Windows `agy-node.cmd`, the macOS app bundle, the Linux `antigravity` launcher. |

## Features by system

| Feature | Windows | macOS | Linux | WSL2 |
|---|---|---|---|---|
| ZeroG panel (all pages) | ✓ | ✓ | ✓ | ✓ when Antigravity runs inside WSL (WSLg); with Antigravity on Windows, ZeroG runs on Windows |
| Installer, uninstaller, `--restore`, `--rollback`, `--doctor` | ✓ | ✓ | ✓ | `--target windows` / `--target linux` |
| In-app updates and automatic rollback | ✓ | ✓ | ✓ | as the side it is installed on |
| Restarting only the ZeroG service through Antigravity | ✓ | ✓ (same Antigravity API) | ✓ (same Antigravity API) | as installed |
| Enhanced mode (components in Antigravity's window) | ✓ one-click restart, shortcut parameter | ✓ one-click restart, "Antigravity (ZeroG)" launcher, optional relaunch after a cold start (off by default) — not yet tested on a Mac | ✓ one-click restart, an XDG "Antigravity (ZeroG)" `.desktop` launcher in `~/.local/share/applications`, or start `antigravity --remote-debugging-port=0` by hand — not yet tested with Antigravity for Linux | as Linux, for Antigravity inside WSL |
| Translation of Antigravity's interface (12 languages) | ✓ (the shortcuts get the flag) | ✓ through enhanced mode | ✓ through enhanced mode | as Linux |
| Left-sidebar entry (MCP App `zerog_panel`) | ✓ | ✓ | ✓ | as installed |
| Standalone proxy (relay, port detection, connection test, forced HTTP/1.1) | ✓ restart and shortcuts | ✓ restart and the launcher | ✓ restart and the `.desktop` launcher | as installed |
| Packages ([INSTALL.md](INSTALL.md#packages)) | `…-windows-setup.exe`; `Install ZeroG.cmd` in the zip | `.dmg`; Homebrew cask; `Install ZeroG.command` in the zip | `.deb` (Debian, Ubuntu); other distributions: the zip | the zip, with `--target` |
| One-click account switching | ✓ (Windows Credential Manager) | experimental: the login Keychain through `/usr/bin/security` | experimental: the Secret Service (GNOME Keyring, KWallet) through `secret-tool`; without a keyring, Antigravity's fallback file and owner-only copies in `~/.zerog/vault` | as the side it is installed on |
| Switching the sign-in of Antigravity's CLI `agy` along | ✓ when `~/.gemini/antigravity-cli` exists | experimental, as switching | experimental, as switching | as installed |
| Quota of saved accounts via the desktop service (background readings, "read now") | ✓ (agy 1.5.22+ optional) | ✓ (agy 1.5.22+ optional) | ✓ (agy 1.5.22+ optional) | as installed |
| Low-quota suggestion; automatic switching | ✓ | ✓ suggestion; automatic switching experimental, as switching | ✓ suggestion; automatic switching experimental, as switching | as installed |
| Proxy per account (when ZeroG starts Antigravity, and for agy) | ✓ | ✓ | ✓ | as installed |
| Sign-in on SSH hosts | ✓ with the OpenSSH client (a Windows optional feature) | ✓ | ✓ (`ssh` installed) | as installed |
| Instances (more Antigravity windows) | ✓ | ✓ | ✓ | as installed |
| Tray / menu bar icon | ✓ system tray (PowerShell) | ✓ menu bar (`osascript`) | ✓ notification area, needs `yad` (and `curl` to switch from the menu) | as installed |
| `zerog` command line and `zerog-mcp` | ✓ (`.cmd` launchers) | ✓ | ✓ | as installed |
| Local font picker | ✓ | ✓ (system, library, user and downloadable font folders) | ✓ (`/usr/share/fonts`, `~/.local/share/fonts`, …) | as Linux |
| Reveal a file in the file manager | Explorer | Finder | opens the folder (`xdg-open`) | as Linux |
| AI helpers and external subagents (Codex CLI, Claude Code CLI, custom providers) | ✓ | ✓ | ✓ | as installed |
| SSH remote usage, cross-device settings sync | ✓ with the OpenSSH client | ✓ | ✓ (`ssh` installed) | as installed |
| WSL2 distribution detection, sign-in sync, stopping the WSL-side server | ✓ (`wsl.exe`) | — | — | from the Windows side |
| Agent rules, usage, quota, context, sessions, tasks, prompts | ✓ | ✓ | ✓ | ✓ |

ZeroG 0.6.14 verified the bundled quota service on Windows 11 with Antigravity 2.41.1 using a temporary profile for the signed-in account. Separate saved accounts, macOS and Linux were tested with stand-ins. The desktop RPC and its startup messages can change with Antigravity updates. The optional CLI fallback needs agy 1.5.22 or newer.

✓ = available. On systems below **Verified**, "available" means implemented and covered by tests, not run with Antigravity there. "Experimental" in a cell: implemented and tested against stand-ins for the Keychain, the keyring and Antigravity, never with a real Antigravity on that system. Sign-in on SSH hosts needs a remote machine with a POSIX `sh` (it writes into `~/.gemini` there). Since Antigravity 2.6 every instance shares the one Google sign-in kept in the system credential store, so instances separate projects and settings, not accounts. The rows new in 0.5 (from switching `agy` along to the command line) are implemented and covered by tests on Windows, macOS and Linux; on Windows the tray icon has also been run for real, the others not yet against a real Antigravity and agy. The rows new in 0.6 (the translation row, the left-sidebar entry, the standalone proxy, AI helpers, SSH remote usage and WSL2) are implemented and covered by tests; outside Windows they have not yet been run with a real Antigravity, and the WSL2 row not yet on a WSL2 machine.

## When Antigravity updates

### What ZeroG does by itself

- **Reading goes on, writing waits.** When Antigravity runs a version ZeroG has not seen before, ZeroG checks it once, read-only, a little after the start: the language server's read-only calls, the conversation folders and one transcript, the plugin folder and whether Antigravity's stored sign-in is still readable (and, on Windows, its scope file). The result is in Settings → Diagnostics → Compatibility, with **Check now** to run it again; a failed check is repeated every hour.
- **Account switching** rewrites Antigravity's sign-in, so on a version not yet verified by hand it waits until the check passed for everything switching needs (the account calls, the stored sign-in, the scope file). Until then the Accounts page says why and offers to switch anyway, once you tick that you accept it for this version. Quota, usage, sessions and every other page never wait.
- **Window components** look for the parts of Antigravity's window they attach to; one that is gone is listed as "not seen since the update" with the components that need it, and those turn themselves off.
- **New enum values** (a step status, a step type, a model provider… that the earlier version never sent) are listed too: ZeroG maps the values it knows and a new one falls back to a default, so the list says where a mapping may need a look.

Only ids, enum names, versions and times are kept for this (in `compat.json` in ZeroG's data folder), nothing from conversations.

### Maintainers: the routine for a new Antigravity version

Everything ZeroG uses from Antigravity is named in one place: the window parts and theme variables in [`src/shared/host-anchors.ts`](../src/shared/host-anchors.ts), the language-server methods, enum families and values, request values, paths and the credential name in [`src/host/contract.ts`](../src/host/contract.ts). `tests/host-contract.test.ts` fails when code uses one that is not registered there, so the list stays complete.

1. Update Antigravity and open its main window in enhanced mode. With the local host running, the scan checks whether the native bridge can identify a window. A missing match fails the scan. If this check is skipped, verify the live window separately before release.
2. Run `pnpm compat:scan`. Read-only: it fetches the window's code from the running language server and reads the language server's binary, then reports every registered item that is missing (exit code 1), enum values added or removed since the last recorded version, translation entries whose English text is gone, and new interface text the translation does not cover. `--json` gives everything; `--install <folder>` points it at another installation.
3. Fix what it reports: selectors in `host-anchors.ts`, methods and enum values in `contract.ts`, the mappings in `src/agents/steps.ts` and `src/host/adapter.ts`, the translation in `src/native/i18n/` (next step).
4. Bring every language along. The Simplified Chinese tables (`zh-cn-extra.ts` for new text, `templates.ts` for text with a number or name in it) are the one list of what ZeroG translates; Traditional Chinese is converted from them, and each other language has its table in `src/native/i18n/tables/<lang>.ts`, keyed by the English text.
   1. Add the new text the scan lists to the Chinese tables, and drop or reword the entries whose English is gone.
   2. `pnpm i18n:native status` shows what each of the other languages now lacks (`--lang ja,ko` for some only).
   3. `pnpm i18n:native todo --out <file>` writes a work file: per language, every missing text, template and unit as an empty string, with the Chinese next to each for context. Fill in the empty strings (by hand, or by handing the file to a translator or a model with that context; placeholders such as `{1|dur}` must stay).
   4. `pnpm i18n:native merge <file>` takes the translations into the tables, rejects ones that lost a placeholder, drops entries whose English is no longer in the Chinese tables and rewrites the tables in the source's order. Empty strings stay to do.
   `tests/native-i18n.test.ts` fails while any language lacks a text, a template or a unit, so a release cannot leave a language behind; `pnpm compat:scan` ends with the same per-language summary. A new language with a table: add it to `NATIVE_TRANSLATION_LOCALES` in `src/shared/api/settings.ts`, then `todo` and `merge` create its table.
5. Run `pnpm compat:scan --save`. It writes `tests/fixtures/agy/<version>/scan.json` (what this version has; interface text only as hashes) and records the language server's answers to ZeroG's read-only calls plus the start of one transcript in `rpc/*.json` and `transcript.jsonl`. These come from **your own** Antigravity: only the fields ZeroG reads are kept, and every name, e-mail address, title, message, path, model name and id is replaced, but read the files before committing them.
6. Run `pnpm test`. `tests/host-fixtures.test.ts` replays every recorded version through the code that reads it (account, quota, models, sessions, sidecars, MCP servers, plugin rules, steps, token use, the context window, transcripts), so a future change that breaks an older version fails here.
7. Once the version has been used day to day, add it to `VERIFIED_HOST_VERSIONS` in `host-anchors.ts` and to the table above. Account switching then runs on it without waiting for the check.

## What CI runs

On every pull request and push to `main`, lint, the type check (including `scripts/`) and the release-notes test run once on `ubuntu-24.04` with Node.js 22.13 ([lint.yml](../.github/workflows/lint.yml)), also for documentation-only changes. Changes to anything but documentation also run [ci.yml](../.github/workflows/ci.yml):

- `ubuntu-24.04`, `windows-latest` and `macos-latest` with Node.js 22.13, plus `ubuntu-24.04` with Node.js 24: unit and integration tests, build, a smoke test of the built service, and the **end-to-end update test** (`scripts/e2e-update.mjs`: real builds installed with the installer, a loopback release feed, real restarts through a stand-in for Antigravity's API, checksum refusal, broken and crashing releases rolled back).
- On the same three systems: build the release package, unpack it like a user, then `install`, `--doctor`, install again, `--restore` and uninstall in a throw-away profile; `shellcheck` on the shell scripts; a Windows PowerShell 5.1 parse check of the PowerShell scripts.

Every Monday, and by hand before a release, the full set runs: `ubuntu-24.04`, `ubuntu-22.04`, `windows-latest`, `windows-2022` and `macos-latest` × Node.js 22.13 and 24, and the installer check on all five.

A version tag additionally runs the release workflow ([release.yml](../.github/workflows/release.yml)) before anything is published.

## Not tested yet

Said plainly, so nobody relies on it by accident:

- Antigravity on macOS and on Linux with ZeroG (installer and updater are CI-tested; the panel and enhanced mode have not been used with a real Antigravity there).
- One-click account switching on macOS and Linux with a real Antigravity, its Keychain entry and a real keyring (only stand-ins so far).
- Intel Macs, ARM Windows, ARM Linux.
- WSL2 scenarios B and C on a real machine.
- Day-to-day use with Antigravity versions other than 2.38.0. 2.39.0, 2.40.0, 2.40.1 and 2.41.1 have passed scans and fixture replay.
