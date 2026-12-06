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
const zip = `${PRODUCT}-v${version}-universal.zip`;

process.stdout.write(`${body}

---

### Install or update

- **Already installed (0.4.0 or later):** ZeroG finds this release by itself (Settings → 更新 / Update center) and installs it next to the running version after checking it.
- **New install, or from 0.3.x:** download \`${zip}\`, unpack it, then run \`install.ps1\` (Windows) or \`./install.sh\` (macOS, Linux, WSL). See [docs/INSTALL.md](https://github.com/${process.env.GITHUB_REPOSITORY ?? 'OWNER/ZeroG-AGY-Toolkit'}/blob/v${version}/docs/INSTALL.md).

### Verify the download

\`\`\`sh
sha256sum -c SHA256SUMS.txt --ignore-missing          # Linux / WSL
shasum -a 256 -c SHA256SUMS.txt --ignore-missing      # macOS
\`\`\`
\`\`\`powershell
(Get-FileHash .\\${zip} -Algorithm SHA256).Hash.ToLower()   # compare with SHA256SUMS.txt
\`\`\`
`);
