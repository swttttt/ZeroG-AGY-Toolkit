// The ways in that do not go through the in-app updater: the Homebrew cask, pinned to one release
// whose checksum comes from its signed SHA256SUMS.txt (scripts/cask.mjs), and the installer scripts,
// which build from source only with the exact versions in pnpm-lock.yaml.
import { generateKeyPairSync, sign } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CASK_FILE, caskUrl, parseChecksums, pinCask, verifySignature } from '../scripts/cask.mjs';
import { compareSemver, parseSemver } from '../src/update/semver';
import { parseChecksums as updaterChecksums, sha256, verifySignature as updaterSignature } from '../src/update/verify';

const root = join(__dirname, '..');
const cask = readFileSync(CASK_FILE, 'utf8');
const { version: packageVersion } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

describe('Homebrew cask', () => {
  it('pins one stable release: its version, its SHA-256, and a url built from that version', () => {
    const version = /^\s*version "([^"]+)"$/m.exec(cask)?.[1];
    expect(version, 'version "X.Y.Z"').toMatch(/^\d+\.\d+\.\d+$/);
    expect(cask).toMatch(/^\s*sha256 "[0-9a-f]{64}"$/m);
    expect(cask).not.toMatch(/:latest|:no_check/);
    // The url names the file through #{version}, so the checksum always describes the file Homebrew downloads.
    expect(cask).toContain(`url "${caskUrl()}"`);
    expect(caskUrl()).toBe('https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/download/v#{version}/ZeroG-AGY-Toolkit-v#{version}-universal.zip');
  });

  it('is never ahead of package.json', () => {
    const version = /^\s*version "([^"]+)"$/m.exec(cask)![1]!;
    expect(parseSemver(version)).not.toBeNull();
    expect(compareSemver(version, packageVersion), `cask ${version}, package.json ${packageVersion}`).toBeLessThanOrEqual(0);
  });

  it('is rewritten by scripts/cask.mjs in place, and only for a url that follows the version', () => {
    const hash = 'a'.repeat(64);
    const pinned = pinCask(cask, '9.8.7', hash);
    expect(pinned).toContain('version "9.8.7"');
    expect(pinned).toContain(`sha256 "${hash}"`);
    // Everything else stays as it was.
    const strip = (text: string) => text.replace(/^\s*(version|sha256) .*$/gm, '');
    expect(strip(pinned)).toBe(strip(cask));
    expect(() => pinCask(cask, '1.0.0-beta.1', hash)).toThrow(/betas/);
    expect(() => pinCask(cask, '1.0.0', 'xyz')).toThrow(/SHA-256/);
    const moving = cask.replace(caskUrl(), 'https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest/download/ZeroG-AGY-Toolkit-universal.zip');
    expect(() => pinCask(moving, '1.0.0', hash)).toThrow(/must download/);
  });

  it('checks the release signature exactly like the in-app updater', () => {
    const key = generateKeyPairSync('ed25519');
    const pem = key.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const zip = 'ZeroG-AGY-Toolkit-v1.2.3-universal.zip';
    const list = Buffer.from(`${sha256('zip')}  ${zip}\n${sha256('meta')}  release.json\n`);
    const sig = `${sign(null, list, key.privateKey).toString('base64')}\n`;
    const forged = `${sign(null, list, generateKeyPairSync('ed25519').privateKey).toString('base64')}\n`;
    const tampered = Buffer.from(list.toString().replace(sha256('zip'), sha256('other')));
    for (const [message, signature, expected] of [
      [list, sig, true],
      [list, forged, false],
      [tampered, sig, false],
      [list, 'not base64 at all', false],
    ] as const) {
      expect(verifySignature(message, signature, pem)).toBe(expected);
      expect(updaterSignature(message, signature, pem)).toBe(expected);
    }
    expect(parseChecksums(list.toString())).toEqual(updaterChecksums(list.toString()));
    expect(parseChecksums(list.toString()).get(zip)).toBe(sha256('zip'));
  });
});

describe('installer scripts building from source', () => {
  const sh = readFileSync(join(root, 'install.sh'), 'utf8');
  const ps1 = readFileSync(join(root, 'install.ps1'), 'utf8');

  it('use pnpm with the lockfile, or corepack, and never npm', () => {
    for (const [name, text] of [
      ['install.sh', sh],
      ['install.ps1', ps1],
    ] as const) {
      expect(text, name).not.toMatch(/\bnpm (?:install|ci|run|i)\b/);
    }
    expect(sh).toContain('pnpm_run() { pnpm "$@"; }');
    expect(sh).toContain('pnpm_run() { corepack pnpm "$@"; }');
    expect(sh).toContain('pnpm_run install --frozen-lockfile');
    expect(ps1).toContain('& pnpm install --frozen-lockfile');
    expect(ps1).toContain('& corepack pnpm install --frozen-lockfile');
  });

  // Runs a copy of install.sh in a temp folder, with stand-ins for node, pnpm and corepack that
  // only record how they were called: nothing is built or installed, no profile is touched.
  describe.runIf(process.platform !== 'win32')('install.sh in a folder without a build', () => {
    function run(tools: Record<string, number>) {
      const dir = mkdtempSync(join(tmpdir(), 'zerog-install-sh-'));
      mkdirSync(join(dir, 'scripts'));
      copyFileSync(join(root, 'install.sh'), join(dir, 'install.sh'));
      copyFileSync(join(root, 'scripts', 'node.sh'), join(dir, 'scripts', 'node.sh'));
      const bin = join(dir, 'bin');
      mkdirSync(bin);
      // Only what the script needs from the system, so no pnpm or corepack of this machine is found.
      for (const tool of ['dirname', 'uname', 'grep']) {
        symlinkSync(spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim(), join(bin, tool));
      }
      const calls = join(dir, 'calls.log');
      for (const [name, exit] of Object.entries(tools)) {
        writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\nexit ${exit}\n`, { mode: 0o755 });
      }
      const res = spawnSync('/bin/sh', [join(dir, 'install.sh')], { env: { PATH: bin, HOME: dir }, encoding: 'utf8' });
      const log = (() => {
        try {
          return readFileSync(calls, 'utf8')
            .split('\n')
            .filter((l) => l && !l.startsWith('node -e'));
        } catch {
          return [];
        }
      })();
      return { status: res.status, stderr: res.stderr, log };
    }

    it('builds with pnpm and the lockfile when pnpm is there', () => {
      const r = run({ node: 0, pnpm: 0, corepack: 0 });
      expect(r.status).toBe(0);
      expect(r.log).toEqual(['pnpm install --frozen-lockfile', 'pnpm build', 'node dist/installer/zerog-install.mjs install']);
    });

    it('runs pnpm through corepack without pnpm, and stops when the install fails', () => {
      expect(run({ node: 0, corepack: 0 }).log).toEqual(['corepack pnpm install --frozen-lockfile', 'corepack pnpm build', 'node dist/installer/zerog-install.mjs install']);
      const failed = run({ node: 0, corepack: 1 });
      expect(failed.status).not.toBe(0);
      expect(failed.log).toEqual(['corepack pnpm install --frozen-lockfile']);
    });

    it('stops with a clear message when there is neither', () => {
      const r = run({ node: 0, npm: 0 });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/Building from source needs pnpm/);
      expect(r.log).toEqual([]);
    });
  });
});
