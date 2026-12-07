# Roadmap

What ZeroG-AGY-Toolkit has, what comes next and what is being considered. Dates are not promised; order is. Feedback and votes (👍 on the matching issue) shape the order.

## Done

| Version | Highlights |
|---|---|
| 0.1 – 0.2 | ZeroG panel as an Antigravity sidecar: dashboard, usage, context, quota, sessions, native task center; design system; 10 interface languages |
| 0.3 | Enhanced mode (components in Antigravity's window), one-click account switching (Windows), projects, prompt studio, cost estimates with built-in prices, usage across devices, agent rules, font picker, macOS support, 13 languages |
| 0.4 | Open-source release: ZeroG-AGY-Toolkit brand, in-app updates from GitHub Releases with verification and automatic rollback, installer for Windows, macOS, Linux and WSL, platform adapter, CI on three systems, release workflow |
| 0.5 | One-click account switching on macOS and Linux (experimental), quota of saved accounts read through Antigravity's CLI `agy`, low-quota suggestions and automatic switching, a proxy per account, sign-in on SSH hosts, instances, tray / menu bar icon, `zerog` command line and read-only MCP server, 18 languages, packages (Windows setup, `.dmg`, `.deb`, Homebrew cask), updates offered in Antigravity's title bar and installed in one click, releases always signed |

The details of every version are in [CHANGELOG.md](CHANGELOG.md).

## Next

- **Test with Antigravity on macOS and Linux** and move them from "CI" to "Verified" ([COMPATIBILITY.md](docs/COMPATIBILITY.md)), one-click account switching included (experimental there until then); the same for WSL2 scenarios B and C.
- **Antigravity version tracking**: verify each new Antigravity release and record it in the compatibility table.
- **Native-speaker review** of the interface and README translations.

## Under consideration

- **Network center**: Antigravity's connection health (language server, model endpoints, proxy detection, latency, a redacted network report). Only things ZeroG can measure without changing system settings.
- **Automation rules**: user-defined notifications on Antigravity events (task finished, waiting for approval, quota reset, context nearly full) with a local log. Never approving anything on the user's behalf.
- **Appearance presets**: more themes (OLED black, greyscale), custom accent colour and radius, live preview.
- **Usage reports**: a weekly summary generated locally.
- Code signing of the release package (Authenticode, Apple notarization) if the project can sustain the certificates.

## Not planned

- Integrations with other agents or model providers — ZeroG is for Antigravity only.
- Telemetry or any cloud service run by the project.
- Changing Antigravity's own files, approvals or requests.
