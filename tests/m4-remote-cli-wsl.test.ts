import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWslLaunchCommand, inspectWsl, isValidDistroName, parseWslHostIp, parseWslList, restartWslServer, restoreWslCredentials, syncWslCredentials } from '../src/platform/wsl';
import type { Handler } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { SshRemoteService } from '../src/server/ssh-remote';
import { registerSshRoutes } from '../src/server/ssh-routes';
import type { SshSyncService } from '../src/server/ssh-sync';
import { DEFAULT_SETTINGS, exportSettings, SettingsStore } from '../src/server/store/settings';
import { UsageShare } from '../src/server/usage-share';
import { CliUsageCollector, parseCliUsageContent } from '../src/telemetry/cli-usage';
import { normaliseGenerations } from '../src/telemetry/generations';
import { GeneratorMetadataResponse } from '../src/host/schemas';

describe('M4: agy CLI usage & safety precheck telemetry', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('extracts both chatModel and auxiliary safety precheck usage from generatorMetadata', () => {
    const parsed = GeneratorMetadataResponse.parse({
      generatorMetadata: [
        {
          stepIndices: [1],
          chatModel: {
            responseModel: 'gemini-3.1-pro',
            modelDisplayName: 'Gemini 3.1 Pro',
            usage: { inputTokens: 1000, cacheReadTokens: 4000, outputTokens: 300, thinkingOutputTokens: 100 },
          },
        },
        {
          stepIndices: [2],
          safetyCheckModel: {
            responseModel: 'sir_flash_lite',
            usage: { inputTokens: 420, cacheReadTokens: 0, outputTokens: 15, thinkingOutputTokens: 0 },
          },
        },
      ],
    });
    const recs = normaliseGenerations('sess-1', parsed, new Map([[1, '2026-12-06T10:00:00Z'], [2, '2026-12-06T10:00:02Z']]));
    expect(recs).toHaveLength(2);
    expect(recs[0]!.model).toBe('gemini-3.1-pro');
    expect(recs[1]!.model).toBe('sir_flash_lite');
    expect(recs[1]!.source).toBe('precheck');
    expect(recs[1]!.input).toBe(420);
  });

  it('scans local agy CLI jsonl/log files while skipping oauth token files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-cli-usage-'));
    dirs.push(dir);
    writeFileSync(
      join(dir, 'usage.jsonl'),
      [
        JSON.stringify({ session_id: 'cli-s1', model: 'gemini-3-flash', timestamp: '2026-12-06T08:00:00Z', usage: { input_tokens: 800, cache_read_tokens: 200, output_tokens: 150 } }),
        '2026-12-06T08:01:00Z scope=agy_tool_safety model=sir_flash_lite input_tokens=310 output_tokens=12',
      ].join('\n'),
    );
    // Secret file must be skipped completely
    writeFileSync(join(dir, 'antigravity-oauth-token.json'), JSON.stringify({ access_token: 'secret', input_tokens: 999999 }));

    const collector = new CliUsageCollector({ dirs: [dir] });
    const res = await collector.collect();
    expect(res.filesScanned).toBe(1);
    expect(res.records).toHaveLength(2);
    expect(res.records[0]).toMatchObject({ model: 'gemini-3-flash', source: 'cli', input: 800, cacheRead: 200, output: 150 });
    expect(res.records[1]).toMatchObject({ model: 'sir_flash_lite', source: 'precheck', input: 310, output: 12 });
    expect(res.sessions.length).toBeGreaterThanOrEqual(1);

    const parsedJson = parseCliUsageContent(JSON.stringify([{ model: 'gemini-2.5-pro', inputTokens: 500, outputTokens: 50 }]), join(dir, 'single.json'));
    expect(parsedJson).toHaveLength(1);
    expect(parsedJson[0]!.input).toBe(500);
  });
});

describe('M4: zero-install SSH remote usage, multi-device SSH aggregation & settings sync', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('pulls remote sessions/usage via SSH without remote ZeroG install and merges into Usage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-ssh-remote-'));
    dirs.push(dir);
    const log = createLogger('error');

    const svc = new SshRemoteService({
      dataDir: dir,
      log,
      run: async (_file, args, opts) => {
        expect(args).toContain('dev-box');
        expect(opts.input).toContain('ZEROG-REMOTE');
        const payload = {
          v: 1,
          ok: true,
          os: 'Linux',
          source: 'rpc',
          fetchedAt: '2026-12-06T11:00:00Z',
          sessions: [{ id: 'remote-s1', title: 'Remote Build', workspace: 'backend', status: 'IDLE', running: false, stepCount: 4, modifiedAt: '2026-12-06T10:55:00Z' }],
          records: [
            { sessionId: 'remote-s1', ordinal: 0, stepIndex: 1, time: '2026-12-06T10:55:00Z', model: 'gemini-3.1-pro', input: 2000, cacheRead: 1000, output: 400, thinking: 50, contextUsed: 3000, contextMax: 1000000, checkpointIndex: -1, retries: 0 },
          ],
        };
        return { code: 0, stdout: `ZEROG-REMOTE ${JSON.stringify(payload)}\n`, stderr: '', timedOut: false };
      },
    });

    const pulled = await svc.pullHost('dev-box');
    expect(pulled).toMatchObject({ ok: true, host: 'dev-box', os: 'Linux', source: 'rpc', sessions: 1, records: 1 });

    const merged = await svc.remoteUsage(['dev-box'], []);
    expect(merged.sessions).toHaveLength(1);
    expect(merged.records).toHaveLength(1);
    expect(merged.records[0]!.device).toMatch(/^ssh:/);
    expect(merged.names.get(merged.records[0]!.device!)).toBe('dev-box (SSH)');

    const listed = await svc.listCached(['dev-box']);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.configured).toBe(true);
  });

  it('pushes and pulls sanitized settings over SSH and over a shared folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-sync-set-'));
    dirs.push(dir);
    const log = createLogger('error');
    let storedB64 = '';

    const sshSvc = new SshRemoteService({
      dataDir: dir,
      log,
      run: async (_f, _a, opts) => {
        if (opts.input.includes('ZEROG_SETTINGS_OP=push')) {
          const m = /ZEROG_SETTINGS_B64='([^']+)'/.exec(opts.input);
          storedB64 = m![1]!;
          return { code: 0, stdout: 'ZEROG-SETTINGS {"ok":true,"op":"push","path":"/home/u/.zerog/synced-settings.json"}\n', stderr: '', timedOut: false };
        }
        return { code: 0, stdout: `ZEROG-SETTINGS {"ok":true,"op":"pull","data":"${storedB64}"}\n`, stderr: '', timedOut: false };
      },
    });

    const exported = exportSettings({ ...DEFAULT_SETTINGS, currency: 'EUR', proxy: { enabled: true, url: 'http://u:secret@127.0.0.1:7890', forceHttp1: true } }, '0.5.0');
    const pushed = await sshSvc.pushSettings('dev-box', exported);
    expect(pushed.ok).toBe(true);
    const pulled = (await sshSvc.pullSettings('dev-box')) as { settings: Record<string, unknown> };
    expect(pulled.settings.currency).toBe('EUR');
    expect('proxy' in pulled.settings).toBe(false);

    // Shared folder settings sync
    const shareDir = mkdtempSync(join(tmpdir(), 'zerog-share-set-'));
    dirs.push(shareDir);
    const settingsStore = new SettingsStore(dir);
    await settingsStore.load();
    await settingsStore.update({ shareDir, currency: 'JPY' });
    const share = new UsageShare({
      dataDir: dir,
      settings: settingsStore,
      source: { sessions: async () => [], records: async () => [], accountAt: () => () => undefined },
      log,
    });
    const pushedShare = await share.pushSettings('0.5.0');
    expect(pushedShare.path).toContain('settings-sync.json');
    const readBack = (await share.readSharedSettings()) as { settings: Record<string, unknown> };
    expect(readBack.settings.currency).toBe('JPY');
    expect('shareDir' in readBack.settings).toBe(false);
  });
});

describe('M4: settings pulls show what they change first, and SSH remote caches can be removed', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const fresh = (prefix: string) => {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  };
  const log = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
  const noSync = { available: () => true, hosts: async () => [], history: async () => [] } as unknown as SshSyncService;
  const caller = (routes: Map<string, Handler>) => (key: string, body: unknown = {}) =>
    routes.get(key)!({ url: new URL(`http://127.0.0.1${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body }) as Promise<{ data: unknown; status: number }>;

  it('applies an SSH settings pull only when it is the file the preview showed', async () => {
    const dir = fresh('zerog-ssh-pull-');
    const store = new SettingsStore(dir);
    await store.load();
    await store.update({ currency: 'USD', proxy: { ...store.get().proxy, url: 'http://me:pull-secret@127.0.0.1:8080' } });
    let remoteFile: unknown = exportSettings({ ...DEFAULT_SETTINGS, currency: 'EUR' }, '0.6.2');
    const remote = new SshRemoteService({
      dataDir: dir,
      log,
      run: async (_f, _a, opts) => {
        expect(opts.input).toContain('ZEROG_SETTINGS_OP=pull');
        const data = Buffer.from(JSON.stringify(remoteFile), 'utf8').toString('base64');
        return { code: 0, stdout: `ZEROG-SETTINGS {"ok":true,"op":"pull","data":"${data}"}\n`, stderr: '', timedOut: false };
      },
    });
    const routes = new Map<string, Handler>();
    registerSshRoutes(routes, { sync: noSync, remote, settings: store, version: '0.6.2' });
    const call = caller(routes);

    const first = (await call('POST /api/ssh/settings/pull', { host: 'dev-box' })).data as { host: string; preview: { changed: string[] }; digest: string };
    expect(first.host).toBe('dev-box');
    expect(first.preview.changed).toEqual(['currency']);
    expect(first.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(store.get().currency).toBe('USD');

    // Applying needs the preview's digest: no pull is taken unseen.
    await expect(call('POST /api/ssh/settings/pull', { host: 'dev-box', apply: true })).rejects.toMatchObject({ status: 400, code: 'expect_required' });
    expect(store.get().currency).toBe('USD');

    // The file on the host changes between the preview and the click.
    remoteFile = exportSettings({ ...DEFAULT_SETTINGS, currency: 'JPY' }, '0.6.2');
    await expect(call('POST /api/ssh/settings/pull', { host: 'dev-box', apply: true, expect: first.digest })).rejects.toMatchObject({ status: 409, code: 'settings_changed' });
    expect(store.get().currency).toBe('USD');

    const second = (await call('POST /api/ssh/settings/pull', { host: 'dev-box' })).data as { digest: string };
    expect(second.digest).not.toBe(first.digest);
    const applied = (await call('POST /api/ssh/settings/pull', { host: 'dev-box', apply: true, expect: second.digest })).data as { applied: boolean; changed: string[]; backup: unknown };
    expect(applied).toMatchObject({ applied: true, changed: ['currency'] });
    expect(applied.backup).toBeTruthy();
    expect(store.get().currency).toBe('JPY');
    // The applied settings come back masked, like every response that carries them.
    expect(store.get().proxy.url).toContain('pull-secret');
    expect(JSON.stringify(applied)).not.toContain('pull-secret');
    await expect(call('POST /api/ssh/settings/pull', { host: 'dev-box', apply: true, expect: 'nope' })).rejects.toMatchObject({ status: 409, code: 'settings_changed' });
  });

  it('applies a shared-folder settings pull only when it is the file the preview showed', async () => {
    const dir = fresh('zerog-share-pull-');
    const shareDir = fresh('zerog-share-pull-folder-');
    const store = new SettingsStore(dir);
    await store.load();
    await store.update({ shareDir, currency: 'EUR' });
    const share = new UsageShare({ dataDir: dir, settings: store, source: { sessions: async () => [], records: async () => [], accountAt: () => () => undefined }, log });
    const { path } = await share.pushSettings('0.6.2');
    await store.update({ currency: 'USD' });
    const routes = createRoutes({ adapter: { mode: 'sidecar' }, settings: store, share, log, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '0.6.2', startedAt: new Date().toISOString() } as unknown as RouteDeps);
    const call = caller(routes);

    const first = (await call('POST /api/share/settings/pull')).data as { preview: { changed: string[] }; digest: string };
    expect(first.preview.changed).toEqual(['currency']);
    expect(store.get().currency).toBe('USD');

    await expect(call('POST /api/share/settings/pull', { apply: true })).rejects.toMatchObject({ status: 400, code: 'expect_required' });
    writeFileSync(path, JSON.stringify(exportSettings({ ...DEFAULT_SETTINGS, currency: 'GBP' }, '0.6.2')));
    await expect(call('POST /api/share/settings/pull', { apply: true, expect: first.digest })).rejects.toMatchObject({ status: 409, code: 'settings_changed' });
    expect(store.get().currency).toBe('USD');

    const second = (await call('POST /api/share/settings/pull')).data as { digest: string };
    expect((await call('POST /api/share/settings/pull', { apply: true, expect: second.digest })).data).toMatchObject({ applied: true, changed: ['currency'] });
    expect(store.get().currency).toBe('GBP');
  });

  it('removes a host with what ZeroG keeps of it, configured or not', async () => {
    const dir = fresh('zerog-ssh-forget-');
    const store = new SettingsStore(dir);
    await store.load();
    await store.update({ sshUsageHosts: ['dev-box', 'build@ci:2222'] });
    const remote = new SshRemoteService({
      dataDir: dir,
      log,
      run: async () => ({ code: 0, stdout: 'ZEROG-REMOTE {"v":1,"ok":true,"os":"Linux","source":"disk","sessions":[{"id":"s1","title":"T","workspace":"","status":"remote","running":false,"stepCount":0}],"records":[]}\n', stderr: '', timedOut: false }),
    });
    const routes = new Map<string, Handler>();
    registerSshRoutes(routes, { sync: noSync, remote, settings: store, version: '0.6.2' });
    const call = caller(routes);
    for (const host of ['dev-box', 'build@ci:2222', 'old-box']) await call('POST /api/ssh/remote/pull', { host });
    const cacheDir = join(dir, 'ssh-remote');
    expect(readdirSync(cacheDir)).toHaveLength(3);
    const hostsNow = async () => ((await call('GET /api/ssh/remote')).data as { hosts: Array<{ host: string; configured: boolean }> }).hosts;
    expect(await hostsNow()).toEqual([expect.objectContaining({ host: 'dev-box', configured: true }), expect.objectContaining({ host: 'build@ci:2222', configured: true }), expect.objectContaining({ host: 'old-box', configured: false })]);

    // A configured host: out of the list, and its cached sessions and usage gone.
    expect((await call('POST /api/ssh/remote/remove', { host: 'dev-box' })).data).toEqual({ ok: true, host: 'dev-box', removed: true });
    expect(store.get().sshUsageHosts).toEqual(['build@ci:2222']);
    // A host that is only cached (removed from the list before): its cache goes too.
    expect((await call('POST /api/ssh/remote/remove', { host: 'old-box' })).data).toEqual({ ok: true, host: 'old-box', removed: true });
    expect((await hostsNow()).map((h) => h.host)).toEqual(['build@ci:2222']);
    expect(readdirSync(cacheDir)).toHaveLength(1);
    // Nothing left to remove; a bad host is refused before anything is touched.
    expect((await call('POST /api/ssh/remote/remove', { host: 'old-box' })).data).toEqual({ ok: true, host: 'old-box', removed: false });
    await expect(call('POST /api/ssh/remote/remove', { host: '../x' })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    expect(existsSync(join(cacheDir))).toBe(true);
    expect(store.get().sshUsageHosts).toEqual(['build@ci:2222']);
  });
});

describe('M4: WSL2 discovery, credential isolation, and server restart automation', () => {
  it('parses UTF-16LE wsl --list --verbose and /etc/resolv.conf host IP', async () => {
    const rawUtf16 = Buffer.from('\ufeff  NAME            STATE           VERSION\r\n* Ubuntu-24.04    Running         2\r\n  Debian          Stopped         2\r\n', 'utf16le');
    const parsed = parseWslList(rawUtf16);
    expect(parsed).toEqual([
      { name: 'Ubuntu-24.04', state: 'Running', version: 2, default: true },
      { name: 'Debian', state: 'Stopped', version: 2, default: false },
    ]);
    expect(parseWslHostIp('# generated\nnameserver 172.24.16.1\n')).toBe('172.24.16.1');
    expect(isValidDistroName('Ubuntu-24.04')).toBe(true);
    expect(isValidDistroName('bad distro;rm')).toBe(false);

    const winStatus = await inspectWsl({ platform: 'win32', runList: async () => ({ code: 0, stdout: rawUtf16 }) });
    expect(winStatus.mode).toBe('windows-host');
    expect(winStatus.supported).toBe(true);
    expect(winStatus.distros).toHaveLength(2);

    const insideStatus = await inspectWsl({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/1', WAYLAND_DISPLAY: 'wayland-0' },
      read: (p) => (p === '/proc/version' ? 'Linux version 5.15.146.1-microsoft-standard-WSL2' : p === '/etc/resolv.conf' ? 'nameserver 172.20.0.1\n' : null),
    });
    expect(insideStatus).toMatchObject({ mode: 'inside-wsl', supported: true, distro: 'Ubuntu-24.04', wslg: true, windowsHostIp: '172.20.0.1' });
  });

  it('isolates credentials via stdin without argv leakage and restarts WSL2 server cleanly', async () => {
    const calls: Array<{ args: string[]; input: string }> = [];
    const runSh = async (_file: string, args: string[], opts: { input: string }) => {
      calls.push({ args, input: opts.input });
      if (opts.input.includes('ZEROG_OP=sync')) return { code: 0, stdout: 'ZEROG-SSH {"v":1,"op":"sync","ok":true,"os":"Linux","written":["~/.gemini/jetski-standalone-oauth-token"],"server":"running"}\n', stderr: '', timedOut: false };
      if (opts.input.includes('ZEROG_OP=restore')) return { code: 0, stdout: 'ZEROG-SSH {"v":1,"op":"restore","ok":true,"os":"Linux","restored":["~/.gemini/jetski-standalone-oauth-token"],"server":"stopped"}\n', stderr: '', timedOut: false };
      return { code: 0, stdout: 'ZEROG-SSH {"v":1,"op":"stop","ok":true,"os":"Linux","stopped":2}\n', stderr: '', timedOut: false };
    };

    const synced = await syncWslCredentials({ distro: 'Ubuntu-24.04', payload: '{"access_token":"tok123"}', alsoCli: true }, { runSh });
    expect(synced).toEqual({ ok: true, distro: 'Ubuntu-24.04', written: ['~/.gemini/jetski-standalone-oauth-token'], server: 'running' });
    expect(calls[0]!.args.join(' ')).not.toContain('tok123');

    const restored = await restoreWslCredentials('Ubuntu-24.04', { runSh });
    expect(restored.restored).toHaveLength(1);

    const stopped = await restartWslServer('Ubuntu-24.04', { runSh });
    expect(stopped).toEqual({ ok: true, distro: 'Ubuntu-24.04', stopped: 2 });

    expect(buildWslLaunchCommand('C:\\Antigravity.exe', 'Ubuntu-24.04', ['--proxy-server=http://127.0.0.1:7890'])).toBe(
      '"C:\\Antigravity.exe" --remote=wsl+Ubuntu-24.04 --remote-debugging-port=0 --proxy-server=http://127.0.0.1:7890',
    );
  });
});
