# Roadmap

What ZeroG-AGY-Toolkit has, what comes next and what is being considered. Dates are not promised; order is. Feedback and votes (👍 on the matching issue) shape the order.

## Done

| Version | Highlights |
|---|---|
| 0.1 – 0.2 | ZeroG panel as an Antigravity sidecar: dashboard, usage, context, quota, sessions, native task center; design system; 10 interface languages |
| 0.3 | Enhanced mode (components in Antigravity's window), one-click account switching (Windows), projects, prompt studio, cost estimates with built-in prices, usage across devices, agent rules, font picker, macOS support, 13 languages |
| 0.4 | Open-source release: ZeroG-AGY-Toolkit brand, in-app updates from GitHub Releases with verification and automatic rollback, installer for Windows, macOS, Linux and WSL, platform adapter, CI on three systems, release workflow |
| 0.5 | One-click account switching on macOS and Linux (experimental), quota of saved accounts read through Antigravity's CLI `agy`, low-quota suggestions and automatic switching, a proxy per account, sign-in on SSH hosts, instances, tray / menu bar icon, `zerog` command line and read-only MCP server, 18 languages, packages (Windows setup, `.dmg`, `.deb`, Homebrew cask), updates offered in Antigravity's title bar and installed in one click, releases always signed |
| 0.6 | Antigravity's own interface in 12 languages, a left-sidebar entry (MCP App `zerog_panel`), a standalone proxy without TUN (credential relay, port detection, connection test, forced HTTP/1.1), window theme presets (`native` / `oled` / `grayscale` / `nord` / `warm`, accent colour, radius, custom CSS), a window enhancement pack (pace reference, context target, stall alert, sidebar options, message editing, Git branch switching, file quick actions, offline Office / HTML preview), optional AI helpers and external subagents (off by default), SSH remote usage, cross-device settings sync and WSL2 automation, `agy` CLI and safety-precheck usage, a compatibility check after every Antigravity update, one-click enhanced mode on Linux and cold-start relaunch on macOS, a clearer update card in the interface language, the third-party extension contract, subagents kept in usage after Antigravity unloads them |

The details of every version are in [CHANGELOG.md](CHANGELOG.md).

## Next

- **Test with Antigravity on macOS and Linux** and move them from "CI" to "Verified" ([COMPATIBILITY.md](docs/COMPATIBILITY.md)), one-click account switching and enhanced mode included (experimental there until then); the same for WSL2 scenarios B and C.
- **Antigravity version tracking**: verify each new Antigravity release and record it in the compatibility table.
- **Native-speaker review** of the interface, the Antigravity interface translation and the README translations.
- **Fresh screenshots** of 0.6: the left-sidebar entry, the proxy and AI settings, and enhanced mode in a real Antigravity window.

## Under consideration

- **Network diagnostics**: building on the standalone proxy, a redacted report of Antigravity's connection health (language server, model endpoints, latency). Only things ZeroG can measure without changing system settings.
- **Automation rules**: user-defined notifications on Antigravity events (task finished, waiting for approval, quota reset, context nearly full) with a local log. Never approving anything on the user's behalf.
- **Appearance**: a live preview for theme presets and custom CSS, and themes shared through the [extension registry](plugins/registry.json).
- **Usage reports**: a weekly summary generated locally.
- Code signing of the release package (Authenticode, Apple notarization) if the project can sustain the certificates.

## Not planned

- A general control panel for other IDEs or agent hosts — ZeroG is built around Antigravity. External CLIs and model APIs appear only as optional helpers inside Antigravity (off by default, configured by the user), never as a replacement for it.
- Telemetry or any cloud service run by the project.
- Changing Antigravity's own files, approvals or requests.
