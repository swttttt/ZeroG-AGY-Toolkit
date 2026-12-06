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
| Windows 10 x64 | **CI** | Windows Server 2022 runner (same code base as Windows 10 21H2). |
| Windows on ARM | Experimental | |
| macOS 11+ on Apple Silicon | **CI** | `macos-latest` runner (arm64). Not yet run with Antigravity on a Mac. |
| macOS 11+ on Intel | Experimental | No Intel runner in CI. |
| Ubuntu 22.04 / 24.04 LTS, x64 | **CI** | `ubuntu-22.04`, `ubuntu-24.04` runners. Not yet run with Antigravity for Linux. |
| Other Linux distributions, Linux on ARM | Experimental | Needs a desktop session for Antigravity. |
| WSL2 | Experimental | Scenario detection and `--target windows / linux` are implemented; not tested on a WSL2 machine yet. |
| WSL1, Windows 7/8, macOS 10.15 and older | Unsupported | |

### Antigravity

| Version | Status |
|---|---|
| 2.38.0 | Verified (Windows 11). |
| Later 2.x | Expected to work. After an Antigravity update, Settings → Diagnostics → Compatibility shows any interface element or API that changed; components that depend on a missing element turn themselves off instead of breaking the window. |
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
| Enhanced mode (components in Antigravity's window) | ✓ one-click restart, shortcut parameter | ✓ one-click restart, "Antigravity (ZeroG)" launcher — not yet tested on a Mac | start Antigravity with `antigravity --remote-debugging-port=0` — untested | as Linux, for Antigravity inside WSL |
| One-click account switching | ✓ (Windows Credential Manager) | — | — | — |
| Local font picker | ✓ | ✓ (system, library, user and downloadable font folders) | ✓ (`/usr/share/fonts`, `~/.local/share/fonts`, …) | as Linux |
| Reveal a file in the file manager | Explorer | Finder | opens the folder (`xdg-open`) | as Linux |
| Agent rules, usage, quota, context, sessions, tasks, prompts | ✓ | ✓ | ✓ | ✓ |

✓ = available. On systems below **Verified**, "available" means implemented and covered by tests, not run with Antigravity there.

## What CI runs

On every pull request and push to `main` ([ci.yml](../.github/workflows/ci.yml)):

- `ubuntu-24.04`, `ubuntu-22.04`, `windows-latest`, `windows-2022`, `macos-latest` × Node.js 22.13 and 24: lint, type check, unit and integration tests, build, a smoke test of the built service, and the **end-to-end update test** (`scripts/e2e-update.mjs`: real builds installed with the installer, a loopback release feed, real restarts through a stand-in for Antigravity's API, checksum refusal, broken and crashing releases rolled back).
- On each system: build the release package, unpack it like a user, then `install`, `--doctor`, install again, `--restore` and uninstall in a throw-away profile; `shellcheck` on the shell scripts; a Windows PowerShell 5.1 parse check of the PowerShell scripts.

A version tag additionally runs the release workflow ([release.yml](../.github/workflows/release.yml)) before anything is published.

## Not tested yet

Said plainly, so nobody relies on it by accident:

- Antigravity on macOS and on Linux with ZeroG (installer and updater are CI-tested; the panel and enhanced mode have not been used with a real Antigravity there).
- Intel Macs, ARM Windows, ARM Linux.
- WSL2 scenarios B and C on a real machine.
- Antigravity versions other than 2.38.0.
