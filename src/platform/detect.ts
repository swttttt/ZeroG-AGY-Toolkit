// Which system ZeroG runs on, in the detail the installer, the updater and
// the diagnostics page need. Pure: every input can be replaced in tests.
import { readFileSync } from 'node:fs';
import { arch as osArch, cpus, release as osRelease } from 'node:os';

import type { PlatformInfo } from '../shared/update.js';

export type { PlatformInfo, OsKind, SupportLevel } from '../shared/update.js';

export interface DetectInput {
  platform?: NodeJS.Platform;
  arch?: string;
  release?: string;
  env?: NodeJS.ProcessEnv;
  node?: string;
  read?: (path: string) => string | null;
  cpuModel?: string;
}

const readText = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};

export function parseOsRelease(text: string | null): PlatformInfo['distro'] | undefined {
  if (!text) return undefined;
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) map.set(m[1]!, m[2]!.replace(/^["']|["']$/g, ''));
  }
  const id = map.get('ID');
  if (!id) return undefined;
  return { id, versionId: map.get('VERSION_ID') ?? '', name: map.get('PRETTY_NAME') ?? map.get('NAME') ?? id };
}

/** WSL announces itself in the kernel version: "…-microsoft-standard-WSL2" (WSL2) or "…-Microsoft" (WSL1). */
export function wslVersion(procVersion: string | null, env: NodeJS.ProcessEnv): 1 | 2 | null {
  const v = procVersion ?? '';
  if (/microsoft-standard|wsl2/i.test(v)) return 2;
  // WSL1's emulated kernel: "4.4.0-22621-Microsoft (Microsoft@Microsoft.com)".
  if (/-Microsoft\b/.test(v)) return 1;
  // A custom WSL2 kernel still carries "microsoft" in lower case.
  if (/microsoft/i.test(v)) return 2;
  if (env.WSL_DISTRO_NAME) return env.WSL_INTEROP ? 2 : 1;
  return null;
}

/** Ubuntu LTS releases the CI runs the installer and updater on. */
const CI_UBUNTU = new Set(['22.04', '24.04']);

export function detectPlatform(input: DetectInput = {}): PlatformInfo {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const read = input.read ?? readText;
  const arch = input.arch ?? osArch();
  const release = input.release ?? osRelease();
  const node = input.node ?? process.versions.node;
  const base = { platform, arch, osRelease: release, node };

  if (platform === 'win32') {
    // Windows 11 reports itself as 10.0 with a build of 22000 or later.
    const build = Number(release.split('.')[2] ?? 0);
    const name = release.startsWith('10.') ? (build >= 22000 ? 'Windows 11' : 'Windows 10') : `Windows ${release}`;
    // Windows 11 x64 is what the maintainers run Antigravity on; Windows 10's code base is covered
    // by the Windows Server 2022 CI runner (build 20348). Other architectures are untested.
    const support = !release.startsWith('10.') ? 'unsupported' : arch !== 'x64' ? 'experimental' : build >= 22000 ? 'verified' : 'ci';
    return { ...base, os: 'windows', label: `${name} (${release}) · ${arch}`, support };
  }
  if (platform === 'darwin') {
    const cpu = input.cpuModel ?? cpus()[0]?.model ?? '';
    // An x64 Node on an Apple chip runs under Rosetta; the CPU model still says Apple.
    const appleSilicon = arch === 'arm64' || /apple/i.test(cpu);
    const major = Number(release.split('.')[0]);
    // Darwin 20 is macOS 11; Darwin 24 is macOS 15.
    const macos = major >= 20 ? `macOS ${major - 9}` : `macOS (Darwin ${release})`;
    // CI runs on Apple Silicon only; Intel Macs are expected to work but are not tested.
    const support = major < 20 ? 'unsupported' : appleSilicon ? 'ci' : 'experimental';
    return { ...base, os: 'macos', label: `${macos} · ${appleSilicon ? 'Apple Silicon' : 'Intel'} · ${arch}`, mac: { appleSilicon }, support };
  }
  if (platform === 'linux') {
    const distro = parseOsRelease(read('/etc/os-release'));
    const wsl = wslVersion(read('/proc/version'), env);
    const name = distro?.name ?? 'Linux';
    if (wsl) {
      return {
        ...base,
        os: wsl === 2 ? 'wsl2' : 'wsl1',
        label: `${name} · ${arch} · WSL${wsl}`,
        ...(distro ? { distro } : {}),
        wsl: { version: wsl, distro: env.WSL_DISTRO_NAME ?? null, interop: !!env.WSL_INTEROP || !!read('/proc/sys/fs/binfmt_misc/WSLInterop') },
        // Antigravity needs a desktop: WSLg exists only on WSL2.
        support: wsl === 2 ? 'experimental' : 'unsupported',
      };
    }
    const ci = distro?.id === 'ubuntu' && CI_UBUNTU.has(distro.versionId) && arch === 'x64';
    return { ...base, os: 'linux', label: `${name} · ${arch}`, ...(distro ? { distro } : {}), support: ci ? 'ci' : 'experimental' };
  }
  return { ...base, os: 'linux', label: `${platform} · ${arch}`, support: 'unsupported' };
}
