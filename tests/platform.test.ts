// Platform detection and the platform adapter: which system, how well it is
// supported (honestly), where things go, and how the ZeroG service restarts.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPlatformAdapter, hostRestartSidecar, installedPluginDir } from '../src/platform/adapter';
import { detectPlatform, parseOsRelease, wslVersion } from '../src/platform/detect';

const UBUNTU = 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\n';
const FEDORA = 'NAME="Fedora Linux"\nVERSION_ID=41\nID=fedora\nPRETTY_NAME="Fedora Linux 41 (Workstation Edition)"\n';
const reader = (files: Record<string, string>) => (p: string) => files[p] ?? null;

describe('platform detection', () => {
  it('tells Windows 11 from Windows 10 by build number', () => {
    expect(detectPlatform({ platform: 'win32', arch: 'x64', release: '10.0.26200', env: {} })).toMatchObject({ os: 'windows', label: 'Windows 11 (10.0.26200) · x64', support: 'verified' });
    expect(detectPlatform({ platform: 'win32', arch: 'x64', release: '10.0.19045', env: {} })).toMatchObject({ label: 'Windows 10 (10.0.19045) · x64', support: 'ci' });
    expect(detectPlatform({ platform: 'win32', arch: 'arm64', release: '10.0.26100', env: {} }).support).toBe('experimental');
    expect(detectPlatform({ platform: 'win32', arch: 'x64', release: '6.1.7601', env: {} }).support).toBe('unsupported');
  });

  it('names macOS and Apple Silicon (also under Rosetta)', () => {
    expect(detectPlatform({ platform: 'darwin', arch: 'arm64', release: '24.1.0', env: {}, cpuModel: 'Apple M3' })).toMatchObject({ os: 'macos', label: 'macOS 15 · Apple Silicon · arm64', mac: { appleSilicon: true }, support: 'ci' });
    expect(detectPlatform({ platform: 'darwin', arch: 'x64', release: '23.6.0', env: {}, cpuModel: 'Apple M1' }).mac?.appleSilicon).toBe(true);
    expect(detectPlatform({ platform: 'darwin', arch: 'x64', release: '22.6.0', env: {}, cpuModel: 'Intel(R) Core(TM) i7' })).toMatchObject({ label: 'macOS 13 · Intel · x64' });
    expect(detectPlatform({ platform: 'darwin', arch: 'x64', release: '19.6.0', env: {}, cpuModel: 'Intel' }).support).toBe('unsupported');
    expect(detectPlatform({ platform: 'darwin', arch: 'x64', release: '23.6.0', env: {}, cpuModel: 'Intel(R) Core(TM) i7' }).support).toBe('experimental');
  });

  it('claims CI coverage only for the Ubuntu LTS releases CI runs; other distributions are experimental', () => {
    expect(detectPlatform({ platform: 'linux', arch: 'x64', release: '6.8.0', env: {}, read: reader({ '/etc/os-release': UBUNTU, '/proc/version': 'Linux version 6.8.0-49-generic' }) })).toMatchObject({ os: 'linux', distro: { id: 'ubuntu', versionId: '24.04' }, support: 'ci' });
    expect(detectPlatform({ platform: 'linux', arch: 'arm64', release: '6.11.0', env: {}, read: reader({ '/etc/os-release': FEDORA }) })).toMatchObject({ label: 'Fedora Linux 41 (Workstation Edition) · arm64', support: 'experimental' });
    expect(detectPlatform({ platform: 'linux', arch: 'x64', release: '6.1', env: {}, read: reader({}) })).toMatchObject({ label: 'Linux · x64', support: 'experimental' });
  });

  it('recognises WSL2 and WSL1 from the kernel version', () => {
    const wsl2 = detectPlatform({
      platform: 'linux',
      arch: 'x64',
      release: '5.15.167.4-microsoft-standard-WSL2',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/1_interop' },
      read: reader({ '/etc/os-release': UBUNTU, '/proc/version': 'Linux version 5.15.167.4-microsoft-standard-WSL2 (root@1) (gcc 11.2.0)' }),
    });
    expect(wsl2).toMatchObject({ os: 'wsl2', label: 'Ubuntu 24.04.1 LTS · x64 · WSL2', wsl: { version: 2, distro: 'Ubuntu-24.04', interop: true }, support: 'experimental' });
    expect(wslVersion('Linux version 4.4.0-22621-Microsoft (Microsoft@Microsoft.com) (gcc version 5.4.0 (GCC) )', { WSL_DISTRO_NAME: 'x', WSL_INTEROP: '/run/x' })).toBe(1);
    expect(wslVersion('Linux version 6.6.36.6-custom-microsoft', {})).toBe(2);
    expect(wslVersion('Linux version 6.8.0-49-generic', {})).toBeNull();
    expect(wslVersion(null, { WSL_DISTRO_NAME: 'Debian' })).toBe(1);
    const wsl1 = detectPlatform({ platform: 'linux', arch: 'x64', release: '4.4.0-22621-Microsoft', env: {}, read: reader({ '/proc/version': 'Linux version 4.4.0-22621-Microsoft (Microsoft@Microsoft.com)' }) });
    expect(wsl1).toMatchObject({ os: 'wsl1', support: 'unsupported' });
  });

  it('reads os-release with or without quotes', () => {
    expect(parseOsRelease("ID='debian'\nVERSION_ID=\"12\"\nNAME=Debian")).toEqual({ id: 'debian', versionId: '12', name: 'Debian' });
    expect(parseOsRelease('garbage')).toBeUndefined();
    expect(parseOsRelease(null)).toBeUndefined();
  });
});

describe('platform adapter', () => {
  function plugin(name = 'zerog') {
    const home = mkdtempSync(join(tmpdir(), 'zerog-adapter-'));
    const config = join(home, '.gemini', 'config');
    const dir = join(config, 'plugins', 'zerog');
    mkdirSync(join(dir, 'sidecars', 'hub'), { recursive: true });
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({ name }));
    return { home, config, dir, hub: join(dir, 'sidecars', 'hub') };
  }

  it('updates only a ZeroG plugin installed in Antigravity’s plugin folder', () => {
    const p = plugin();
    expect(installedPluginDir(p.hub, p.config, {})).toBe(p.dir);
    expect(installedPluginDir(null, p.config, {})).toBeNull();
    expect(installedPluginDir(p.hub, join(p.home, 'elsewhere'), {})).toBeNull();
    const other = plugin('someone-else');
    expect(installedPluginDir(other.hub, other.config, {})).toBeNull();
  });

  it('keeps backups and downloads in ~/.zerog unless told otherwise', () => {
    const p = plugin();
    const a = createPlatformAdapter({ home: p.home, env: {}, hubDir: p.hub, configDir: p.config, dataDir: join(p.home, 'data') });
    expect(a.getInstallPath()).toBe(p.dir);
    expect(a.getBackupPath()).toBe(join(p.home, '.zerog', 'backups'));
    expect(a.getUpdatePath()).toBe(join(p.home, '.zerog', 'updates'));
    expect(a.getDataPath()).toBe(join(p.home, 'data'));
    const b = createPlatformAdapter({ home: p.home, env: { ZEROG_BACKUP_DIR: '/b', ZEROG_UPDATE_DIR: '/u' }, hubDir: p.hub, configDir: p.config, dataDir: 'd' });
    expect([b.getBackupPath(), b.getUpdatePath()]).toEqual(['/b', '/u']);
  });

  it('restarts the ZeroG sidecar through Antigravity, never Antigravity itself', async () => {
    const calls: { url: string; body: string; csrf: string }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), csrf: (init.headers as Record<string, string>)['x-codeium-csrf-token']! });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await hostRestartSidecar({ address: '127.0.0.1:5000', csrfToken: 't' }, fetchImpl)).toEqual({ via: 'host', ok: true });
    expect(calls[0]).toEqual({ url: 'http://127.0.0.1:5000/exa.language_server_pb.LanguageServerService/ManageSidecar', body: '{"sidecarId":"zerog/hub","action":"SIDECAR_ACTION_RESTART"}', csrf: 't' });
    const refused = (async () => new Response('denied', { status: 403 })) as unknown as typeof fetch;
    expect(await hostRestartSidecar({ address: '127.0.0.1:5000', csrfToken: 't' }, refused)).toMatchObject({ ok: false, error: expect.stringMatching(/403/) });
  });

  it('falls back to ending its own process (Antigravity restarts it) and does nothing outside a sidecar', async () => {
    const p = plugin();
    const exits: number[] = [];
    const sidecar = createPlatformAdapter({ home: p.home, env: { ANTIGRAVITY_SIDECAR_WEB_PORT: '1234' }, hubDir: p.hub, configDir: p.config, dataDir: 'd', exit: (c) => exits.push(c) });
    expect(await sidecar.restartService()).toEqual({ via: 'exit', ok: true });
    await new Promise((r) => setTimeout(r, 400));
    expect(exits).toEqual([75]);
    const standalone = createPlatformAdapter({ home: p.home, env: {}, hubDir: null, configDir: p.config, dataDir: 'd', exit: (c) => exits.push(c) });
    expect(await standalone.restartService()).toMatchObject({ via: 'none', ok: false });
  });
});
