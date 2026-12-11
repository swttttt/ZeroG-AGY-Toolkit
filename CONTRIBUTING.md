# Contributing to ZeroG-AGY-Toolkit

Thanks for helping. ZeroG is a local-first toolkit for **Google Antigravity only**; contributions that keep it fast, honest about its data and safe for people's machines are very welcome.

## Before you start

- **Bugs, installation, update and compatibility problems**: open an issue with the matching template and attach the diagnostics export (Settings → Diagnostics → Export) or the doctor output.
- **Features**: open a feature request first, so we can agree on the approach before you write code.
- **Security problems**: never in a public issue — see [SECURITY.md](SECURITY.md).

## Development setup

Requirements: Node.js 22.13+ (CI uses 22.13 and 24), pnpm (the version in `package.json` → `packageManager`; `corepack enable` sets it up), Git.

```sh
git clone https://github.com/swttttt/ZeroG-AGY-Toolkit.git
cd ZeroG-AGY-Toolkit
pnpm install --frozen-lockfile
pnpm dev            # API on 127.0.0.1:47810 + UI with hot reload on 127.0.0.1:47811
```

`pnpm dev` connects read-only to the Antigravity running on your computer. To try the plugin inside Antigravity, `pnpm build` and run the installer from the repository (`./install.sh` or `install.ps1`); a development build never replaces itself through the in-app updater.

## Checks

Run all of them before opening a pull request — CI runs lint and the type check once on Linux, and the rest on Windows, macOS and Linux:

```sh
pnpm lint           # repository checks (control characters, secrets, shell scripts, JSON, links, README navigation), then the code rules in biome.json
pnpm typecheck      # the TypeScript code, then the scripts in scripts/ (JSDoc, tsconfig.scripts.json)
pnpm test           # vitest; `pnpm test:coverage` adds a coverage report in coverage/
pnpm build
pnpm smoke          # starts the built service in a throw-away profile
pnpm e2e            # end-to-end update test: real builds, loopback release feed, restarts, rollbacks
```

`pnpm check` runs lint, typecheck, test, build and smoke in one go.

## Rules of the project

- **Only Antigravity.** No integrations with other agents or model providers.
- **No invented data.** Every number comes from Antigravity's own API or files, or is labelled as an estimate with its basis. No mock data in the product.
- **Local first.** No telemetry, no uploads. A new network request needs a setting, a default of off unless it is essential, and an entry in [docs/security.md](docs/security.md).
- **Never break Antigravity.** Window components must fail closed (switch themselves off), never block the window, and leave Antigravity's files, settings and conversations alone.
- **Do not change the plugin ID** (`zerog`): installed users depend on it.
- **External programs** are started with argument arrays, never through a shell (`tests/security.test.ts` checks this).
- **Everything used from Antigravity is registered**: a window part (selector, theme variable) in `src/shared/host-anchors.ts`, a language-server method, enum value or path in `src/host/contract.ts`; `tests/host-contract.test.ts` fails otherwise. After an Antigravity update, follow [the routine in docs/COMPATIBILITY.md](docs/COMPATIBILITY.md#maintainers-the-routine-for-a-new-antigravity-version).
- **Where code goes.** Types shared by the service and the panel: one module per area in `src/shared/api/`, imported through `src/shared/api.ts`. Components in Antigravity's window: `src/native/enhance-runtime.ts` and its modules in `src/native/enhance/`; the build bundles them into one script for the window, so they may import other modules but nothing that needs Node.js, and keep no state at module level. Page styles: `ui/src/styles/pages/`, one file per section, imported by `pages.css` in cascade order, so a new section goes last.
- **Size budgets**: `pnpm smoke` fails when `server.mjs`, the panel's script or stylesheet, or a command-line program grows past its budget ([docs/performance.md](docs/performance.md#体积上限)). Raise a budget only with a reason written there.
- **Every interface string** goes into all 18 locale files (`ui/src/i18n/locales/`); the type check fails when one is missing. Write the English and Simplified Chinese text yourself; for other languages a careful translation is fine, and native speakers are welcome to improve them.
- **Antigravity's own interface text** (the translation in enhanced mode) goes into the Chinese tables in `src/native/i18n/` first, then into every language table with `pnpm i18n:native todo` / `merge`; `tests/native-i18n.test.ts` fails until all 12 languages have it. The routine is in [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md#maintainers-the-routine-for-a-new-antigravity-version).
- **Platforms**: code that differs per system goes behind the platform adapter (`src/platform/`); say in the PR on which systems you tested.

## Pull requests

- One topic per pull request; keep unrelated formatting changes out.
- Fill in the template: purpose, changes, test results, affected areas, related issue.
- Add or update tests for behaviour changes; update the README / docs when behaviour visible to users changes; add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
- Commit messages: a short imperative summary line, details in the body.

## Releases (maintainers)

1. Move the `[Unreleased]` entries in `CHANGELOG.md` under `## [X.Y.Z] — YYYY-MM-DD`; set `version` in `package.json` (`X.Y.Z-beta.N` for a beta).
2. Write `docs/release-notes/X.Y.Z.json`: for each interface language but English (`LOCALES` in `src/shared/api/settings.ts`), the lead of every entry of that section, in the order written, without the entries "For maintainers", at most 110 characters each:
   ```json
   { "zh-CN": ["子代理的用量在 Antigravity 卸载后仍会计入", "…"], "ja": ["…", "…"], "…": [] }
   ```
   The release puts it into `release.json`, and the update card in Antigravity's window shows these lines in the interface language (English when a release has none). `tests/release-notes.test.ts` fails while a language or an entry is missing.
3. Merge to `main`, wait for the CI and Lint workflows to pass. A push tests the current image of each system; before a release, also run the full matrix (the older Ubuntu and Windows images, every system on Node.js 22.13 and 24) on `main`: Actions → CI → Run workflow. It also runs by itself every Monday.
4. Tag the commit on `main`: `git tag vX.Y.Z && git push origin vX.Y.Z`.
5. The release workflow checks the tag against the version, runs every test on three systems, builds the package (the same commit always gives the same zip: its timestamps are the commit's), records build provenance for the zips and the native packages (`gh attestation verify <file> --repo swttttt/ZeroG-AGY-Toolkit`), writes `SHA256SUMS.txt` and signs it with the `ZEROG_SIGNING_KEY` secret (the workflow stops before anything is built or published when that secret is missing or does not match `keys/update-signing.pub`), publishes the GitHub release and downloads it again to verify. Only then do installed copies see the update.
6. Pin the Homebrew cask to the published release (stable releases only): `node scripts/cask.mjs X.Y.Z`. It downloads that release's `SHA256SUMS.txt` and `SHA256SUMS.txt.sig`, checks the signature against `keys/update-signing.pub` (`keys/update-signing.previous.pub` while a key rotation runs, like the release workflow) with Node's own crypto (no dependencies), and writes the version and the SHA-256 of `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` into `Casks/zerog-agy-toolkit.rb`; it changes nothing when the signature does not verify. Commit the cask on `main` and push. Until then Homebrew keeps installing the previous release, which then updates itself.

Only versions that passed the full release workflow are published as stable; anything less is a beta (pre-release).

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
