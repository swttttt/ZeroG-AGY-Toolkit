// The GitHub release text for one version: its CHANGELOG section, then how to
// install and how to check the download. Used by the release workflow.
//
//   node scripts/release-notes.mjs 0.4.0 > notes.md
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT, root, version as pkgVersion } from './lib.mjs';

const version = (process.argv[2] ?? pkgVersion).replace(/^v/, '');
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const start = changelog.search(new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`, 'm'));
if (start < 0) {
  console.error(`CHANGELOG.md has no section for ${version}`);
  process.exit(1);
}
const rest = changelog.slice(start);
const next = rest.slice(3).search(/^## \[/m);
const section = (next < 0 ? rest : rest.slice(0, next + 3)).trim();
// The heading line becomes the release title; the body keeps the rest.
const body = section.split('\n').slice(1).join('\n').trim();
const top = `${PRODUCT}-v${version}`;
const zip = `${top}-universal.zip`;
const repo = process.env.GITHUB_REPOSITORY ?? 'swttttt/ZeroG-AGY-Toolkit';
const docs = `https://github.com/${repo}/blob/v${version}/docs`;

process.stdout.write(`${body}

---

### Install or update

- **Already installed (0.4.0 or later):** ZeroG finds this release by itself — the card in Antigravity's title bar, or Settings → Updates — and installs it next to the running version after checking it. Antigravity does not restart.
- **New install, or from 0.3.x** — pick the file for your system:
  - **Windows:** \`${top}-windows-setup.exe\`, double-click it.
  - **macOS:** \`${top}-macos.dmg\`, open it and double-click \`Install ZeroG.command\`; or with Homebrew: \`brew tap ${repo.split('/')[0]}/zerog https://github.com/${repo} && brew install --cask zerog-agy-toolkit\`.
  - **Debian / Ubuntu:** \`sudo apt install ./${top}-linux.deb\`, then each user runs \`zerog-agy-install\`.
  - **Other Linux, WSL2, or by hand:** unpack \`${zip}\` and run \`install.ps1\` (Windows) or \`./install.sh\` (macOS, Linux, WSL).

  The packages carry no Authenticode or Apple signature, so Windows or macOS asks you to confirm the first start. Details: [docs/INSTALL.md](${docs}/INSTALL.md#packages).

### Verify the download

\`\`\`sh
sha256sum -c SHA256SUMS.txt --ignore-missing          # Linux / WSL
shasum -a 256 -c SHA256SUMS.txt --ignore-missing      # macOS
\`\`\`
\`\`\`powershell
(Get-FileHash .\\${zip} -Algorithm SHA256).Hash.ToLower()   # compare with SHA256SUMS.txt
\`\`\`
`);
