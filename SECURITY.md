# Security policy

## Supported versions

| Version | Security fixes |
|---|---|
| Latest stable release | ✓ |
| Latest beta (if newer than stable) | ✓ |
| Older versions | Update first — ZeroG updates itself from 0.4.0 on |

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Report it privately through GitHub: the repository's **Security** tab → **Report a vulnerability** (GitHub private vulnerability reporting). Include:

- the ZeroG version and system (Settings → About, or `install.ps1 -Doctor` / `./install.sh --doctor`);
- what an attacker can do, and what they need (local access, a malicious web page, a malicious release, …);
- steps to reproduce, or a proof of concept.

Do not include your own tokens, sign-in data or conversation content.

You will get an answer within 7 days. Once a fix is released, the advisory is published with credit to you unless you prefer otherwise.

## Scope

In scope, for example:

- ZeroG's local service (`127.0.0.1`), its token checks and its API;
- the in-app updater: release selection, download, SHA-256 and signature checks, unpacking, installing, rollback;
- the installers and uninstallers;
- the enhanced-mode connection to Antigravity's window;
- account switching and the sign-ins it stores (Windows Credential Manager);
- anything that sends data off the computer.

Out of scope: vulnerabilities in Google Antigravity itself (report those to Google), and the documented property of Chromium's debugging port in enhanced mode — see [docs/security.md](docs/security.md#2-增强模式的调试端口).

## How ZeroG is built to be safe

- Local only, no telemetry. The only network requests are GitHub's public release list and release files (update checks, which can be turned off) and, when you ask for it, exchange rates.
- Updates come only from this repository's GitHub Releases, are verified with SHA-256 (and an Ed25519 signature when the release is signed), are installed next to the running version, and roll back by themselves when they fail.
- Releases are built and published only by the release workflow from a version tag on `main`.
- Logs are redacted (tokens, keys, e-mail addresses).

The full audit, with the code and tests behind each point, is in [docs/security.md](docs/security.md).
