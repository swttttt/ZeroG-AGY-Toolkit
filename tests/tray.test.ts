import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext, Script } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AccountRecord, AccountsResponse, QuotaGroup } from '../src/shared/api';
import { linuxText, linuxTrayHeader, linuxTrayScript, ringSvg } from '../src/tray/linux';
import { MAC_SCRIPT_ID, macTrayHeader, macTrayScript } from '../src/tray/mac';
import { cleanEnv, REFRESH_MS, TrayManager, type TrayLog, type TrayManagerOptions } from '../src/tray/manager';
import { jsString, psQuote, shQuote } from '../src/tray/quote';
import { buildTrayState, cleanText, DEFAULT_TRAY_LABELS, TRAY_LABEL_KEYS, trayStateKey, type TrayState, type TrayStateInput } from '../src/tray/state';
import { WIN_SCRIPT_ID, windowsTrayScript } from '../src/tray/win';

const NOW = Date.parse('2026-12-07T10:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const A = 'aaaaaaaaaaaa';
const B = 'bbbbbbbbbbbb';
const C = 'cccccccccccc';
/** U+2019: PowerShell ends a single-quoted string at it too. */
const RSQUO = String.fromCharCode(0x2019);
/** A name meant to break out of every kind of script string, of yad's menu syntax and of Pango markup (under the 60-character cap). */
const HOSTILE = `<b>&_|a!b x'; Remove-Item -Recurse C:\\; '${RSQUO}"$(calc)\`whoami\``;
const POWERSHELL = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const onWindows = process.platform === 'win32';

function record(id: string, over: Partial<AccountRecord> = {}): AccountRecord {
  return { id, masked: `${id.slice(0, 2)}***@example.com`, firstSeen: iso(NOW - 86_400_000), lastSeen: iso(NOW), days: [], ...over };
}

function accountsResponse(over: Partial<AccountsResponse> = {}, now = NOW): TrayStateInput['accounts'] {
  return {
    current: { id: A, name: 'Real Name', auth: null },
    accounts: [
      record(C, { lastSeen: iso(now - 3_000_000) }),
      record(B, {
        note: 'Work',
        lastSeen: iso(now - 2_000_000),
        plan: { name: 'Pro' },
        quota: { at: iso(now - 5 * 60_000), groups: [{ name: 'Gemini', remaining: 0.4, windows: [{ window: '5h', remaining: 0.4, resetAt: iso(now + 3_600_000) }, { window: 'weekly', remaining: 0.8 }] }] },
      }),
      record(A, { plan: { tier: 'Ultra' }, quota: { at: iso(now - 60_000), groups: [{ name: 'Gemini', remaining: 0.6 }] } }),
    ],
    vault: { supported: true, saved: [B], backup: false },
    switchJob: null,
    ...over,
  };
}

function liveQuota(now = NOW): QuotaGroup[] {
  return [
    {
      name: 'Gemini',
      buckets: [
        { id: 'g5', label: 'Gemini', window: '5h', remainingFraction: 0.72, resetTime: iso(now + 3_600_000) },
        { id: 'gw', label: 'Gemini', window: 'weekly', remainingFraction: 0.9 },
      ],
    },
    { name: 'Claude', buckets: [{ id: 'c5', label: 'Claude', window: '5h', remainingFraction: 0.31 }] },
  ];
}

function makeState(over: Partial<TrayStateInput> = {}): TrayState {
  return buildTrayState({ accounts: accountsResponse(), quota: liveQuota(), locale: 'en', now: NOW, ...over });
}

describe('tray state', () => {
  it('describes the signed-in account, its live quota and the window that runs out first', () => {
    const s = makeState({
      today: { tokens: 1_234_567, calls: 42, cost: { amount: 3.4, currency: 'USD' } },
      antigravity: { path: 'C:\\Programs\\Antigravity\\Antigravity.exe', args: ['--remote-debugging-port=0', '--x y', '; rm -rf /', '-e'] },
    });
    expect(s).toMatchObject({ v: 1, at: iso(NOW), locale: 'en', canSwitch: true, switching: false });
    expect(s.current).toEqual({ id: A, masked: 'aa***@example.com', label: 'aa***@example.com', plan: 'Ultra' });
    expect(s.quota).toEqual({
      at: iso(NOW),
      live: true,
      groups: [
        { name: 'Gemini', windows: [{ label: '5h', remaining: 0.72, resetAt: iso(NOW + 3_600_000) }, { label: 'weekly', remaining: 0.9 }] },
        { name: 'Claude', windows: [{ label: '5h', remaining: 0.31 }] },
      ],
      lowest: { group: 'Claude', window: '5h', remaining: 0.31 },
    });
    expect(s.tooltip).toBe('ZeroG · aa***@example.com · Claude 5h 31%');
    expect(s.today).toEqual({ tokens: 1_234_567, calls: 42, cost: { amount: 3.4, currency: 'USD' }, text: 'Today: 1.2M tokens, about $3.40' });
    // Only plain --flag / --flag=value arguments survive.
    expect(s.antigravity).toEqual({ path: 'C:\\Programs\\Antigravity\\Antigravity.exe', args: ['--remote-debugging-port=0'] });
    expect(s.labels).toEqual(DEFAULT_TRAY_LABELS);
    // The live name from the host is never written.
    expect(JSON.stringify(s)).not.toContain('Real Name');
  });

  it('lists the signed-in account first, then those with a saved sign-in, each with its last reading', () => {
    const s = makeState({ refreshed: { [B]: iso(NOW - 60_000) } });
    expect(s.accounts.map((a) => [a.id, a.current, a.saved])).toEqual([
      [A, true, false],
      [B, false, true],
      [C, false, false],
    ]);
    const work = s.accounts[1]!;
    expect(work).toMatchObject({ label: 'Work', masked: 'bb***@example.com', plan: 'Pro', refreshed: iso(NOW - 60_000) });
    expect(work.quota).toEqual({
      at: iso(NOW - 5 * 60_000),
      groups: [{ name: 'Gemini', windows: [{ label: '5h', remaining: 0.4, resetAt: iso(NOW + 3_600_000) }, { label: 'weekly', remaining: 0.8 }] }],
      lowest: { group: 'Gemini', window: '5h', remaining: 0.4, resetAt: iso(NOW + 3_600_000) },
    });
    expect(s.accounts[2]!.quota).toBeUndefined();
    expect(s.accounts[2]!.refreshed).toBeUndefined();
  });

  it('falls back to the last reading when Antigravity gave no quota', () => {
    const s = makeState({ quota: null });
    expect(s.quota).toEqual({ at: iso(NOW - 60_000), live: false, groups: [{ name: 'Gemini', windows: [{ label: '', remaining: 0.6 }] }], lowest: { group: 'Gemini', window: '', remaining: 0.6 } });
    expect(s.tooltip).toBe('ZeroG · aa***@example.com · Gemini 60%');
  });

  it('handles signed out, no one-click switching and a switch under way', () => {
    const out = makeState({ accounts: accountsResponse({ current: null, vault: { supported: false, saved: [B], backup: false } }) });
    expect(out.current).toBeNull();
    expect(out.quota).toBeNull();
    expect(out.canSwitch).toBe(false);
    expect(out.accounts.every((a) => !a.current && !a.saved)).toBe(true);
    expect(out.tooltip).toBe('ZeroG · Not signed in');
    const job = { id: 'j1', mode: 'switch' as const, from: A, to: B, at: iso(NOW) };
    expect(makeState({ accounts: accountsResponse({ switchJob: { ...job, state: 'closing' } }) }).switching).toBe(true);
    expect(makeState({ accounts: accountsResponse({ switchJob: { ...job, state: 'done' } }) }).switching).toBe(false);
  });

  it('cleans what comes from the accounts, the host and the caller', () => {
    expect(cleanText(`Ev${String.fromCharCode(0x202e)}il${String.fromCharCode(7)}\n name`)).toBe('Ev il name');
    expect(cleanText('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`);
    const s = makeState({
      accounts: accountsResponse({
        accounts: [
          record(A, { note: `${'n'.repeat(200)}` }),
          record('not-an-id'),
          record(B, { masked: `bo${String.fromCharCode(0)}***@x.com`, quota: { at: 'yesterday', groups: [{ name: 'G', remaining: 0.5 }] } }),
        ],
      }),
      quota: [
        { name: 'Gemini', buckets: [{ id: '1', label: 'g', window: '5h', remainingFraction: Number.NaN }, { id: '2', label: 'g', window: 'weekly', remainingFraction: 1.7 }] },
        { name: '', buckets: [{ id: '3', label: 'x', window: '5h', remainingFraction: 0.1 }] },
      ],
      labels: { switchTo: '   ', quit: 'Beenden', confirmTitle: 42, notAKey: 'x' },
      windowNames: { weekly: 'Woche' },
      locale: 'not a locale',
    });
    expect(s.accounts.map((a) => a.id)).toEqual([A, B]);
    expect(s.accounts[1]!.masked).toBe('bo ***@x.com');
    // A reading without a valid time is not shown as a reading.
    expect(s.accounts[1]!.quota).toBeUndefined();
    expect(s.quota?.groups).toEqual([{ name: 'Gemini', windows: [{ label: 'Woche', remaining: 1 }] }]);
    expect(s.tooltip.length).toBeLessThanOrEqual(127);
    expect(s.locale).toBe('en');
    expect(s.labels.switchTo).toBe(DEFAULT_TRAY_LABELS.switchTo);
    expect(s.labels.quit).toBe('Beenden');
    expect(s.labels.confirmTitle).toBe(DEFAULT_TRAY_LABELS.confirmTitle);
    expect(Object.keys(s.labels).sort()).toEqual([...TRAY_LABEL_KEYS].sort());
    expect(makeState({ locale: 'zh-CN' }).locale).toBe('zh-CN');
  });

  it('is pure: the same input gives the same state, and the key ignores only the time stamp', () => {
    expect(makeState()).toEqual(makeState());
    expect(trayStateKey(makeState())).toBe(trayStateKey(makeState({ now: NOW + 5_000 })));
    expect(trayStateKey(makeState())).not.toBe(trayStateKey(makeState({ quota: null })));
  });
});

// ── TrayManager ──────────────────────────────────────────────────────────

const quiet: TrayLog = { info: () => {}, warn: () => {} };

interface Launch {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

describe('TrayManager', () => {
  let home: string;
  let zerog: string;
  let tray: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'zerog-tray-'));
    zerog = join(home, '.zerog');
    tray = join(zerog, 'tray');
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  function manager(over: Partial<TrayManagerOptions> = {}) {
    const launches: Launch[] = [];
    const killed: number[] = [];
    const m = new TrayManager({
      stateDir: zerog,
      platform: 'win32',
      log: quiet,
      spawn: (file, args, o) => {
        launches.push({ file, args, ...o });
      },
      alive: () => false,
      kill: (pid) => killed.push(pid),
      stopWaitMs: 300,
      env: { PATH: '', HOME: home, ELECTRON_RUN_AS_NODE: '1', ZEROG_SIDECAR_TOKEN: 'secret', ANTIGRAVITY_X: '1' },
      ...over,
    });
    return { m, launches, killed };
  }

  const helperFile = () => join(tray, 'helper.json');
  async function writeHelper(info: { pid: number; script?: string; beat?: string }) {
    await mkdir(tray, { recursive: true });
    await writeFile(helperFile(), JSON.stringify({ v: 1, platform: 'win32', started: iso(Date.now()), beat: iso(Date.now()), script: WIN_SCRIPT_ID, ...info }));
  }

  describe('publish', () => {
    it('writes the state file only when what it shows changed', async () => {
      const { m } = manager();
      const s = makeState();
      expect(await m.publish(s)).toBe(true);
      const file = join(zerog, 'tray-state.json');
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(s);
      const before = (await stat(file)).mtimeMs;
      // A newer time stamp alone is no change.
      expect(await m.publish({ ...s, at: iso(NOW + 30_000) })).toBe(false);
      expect(JSON.parse(await readFile(file, 'utf8')).at).toBe(s.at);
      expect((await stat(file)).mtimeMs).toBe(before);
      const changed = makeState({ quota: null, now: NOW + 60_000 });
      expect(await m.publish(changed)).toBe(true);
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(changed);
      expect((await m.status()).lastPublish).toBe(changed.at);
      // Unchanged, but older than REFRESH_MS: written again so its time stamps stay true.
      expect(await m.publish({ ...changed, at: iso(NOW + 60_000 + REFRESH_MS - 1) })).toBe(false);
      expect(await m.publish({ ...changed, at: iso(NOW + 60_000 + REFRESH_MS) })).toBe(true);
    });

    it('does not rewrite after a restart when the file already says the same', async () => {
      const s = makeState();
      expect(await manager().m.publish(s)).toBe(true);
      expect(await manager().m.publish({ ...s, at: iso(NOW + 1) })).toBe(false);
    });

    it('applies publishes in order', async () => {
      const { m } = manager();
      const states = [makeState(), makeState({ quota: null }), makeState({ locale: 'de' })];
      const results = await Promise.all(states.map((s) => m.publish(s)));
      expect(results).toEqual([true, true, true]);
      expect(JSON.parse(await readFile(join(zerog, 'tray-state.json'), 'utf8')).locale).toBe('de');
    });

    it('on Linux also renders the menus and the ring icon', async () => {
      const { m } = manager({ platform: 'linux', which: (n) => (n === 'yad' ? '/usr/bin/yad' : null) });
      await m.publish(makeState());
      const text = await readFile(join(tray, 'linux.txt'), 'utf8');
      expect(text).toMatch(/^menu-online=/m);
      expect(text).toContain(`icon=${join(tray, 'ring-31-amber.svg')}`);
      expect(existsSync(join(tray, 'ring-31-amber.svg'))).toBe(true);
      await m.publish(makeState({ quota: null }));
      expect(existsSync(join(tray, 'ring-60-blue.svg'))).toBe(true);
      expect(existsSync(join(tray, 'ring-31-amber.svg'))).toBe(false);
    });
  });

  describe('start', () => {
    it('writes the helper and starts it once, with a clean environment', async () => {
      const { m, launches } = manager();
      expect(m.supported).toBe(true);
      const [a, b] = await Promise.all([m.start(), m.start()]);
      expect([a, b]).toEqual(['started', 'started']);
      expect(launches).toHaveLength(1);
      const script = join(tray, 'tray-win.ps1');
      expect(launches[0]!.file).toMatch(/powershell\.exe$/i);
      expect(launches[0]!.args).toEqual(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script]);
      expect(launches[0]!.cwd).toBe(tray);
      expect(launches[0]!.env).toEqual({ PATH: '', HOME: home });
      const text = await readFile(script, 'utf8');
      expect(text.charCodeAt(0)).toBe(0xfeff);
      expect(text).toContain(`$Dir = ${psQuote(tray)}`);
      // Started a moment ago: the helper has not written its pid yet, but it is on its way.
      expect(await m.start()).toBe('running');
      expect(launches).toHaveLength(1);
    });

    it('leaves a live helper of the same version alone', async () => {
      await writeHelper({ pid: 4242 });
      const { m, launches } = manager({ alive: (pid) => pid === 4242 });
      expect(await m.start()).toBe('running');
      expect(launches).toHaveLength(0);
      expect(await m.status()).toMatchObject({ running: true, pid: 4242, userQuit: false });
    });

    it('does not trust a pid whose heartbeat is old (the pid may belong to another program now)', async () => {
      await writeHelper({ pid: 4242, beat: iso(Date.now() - 10 * 60_000) });
      const { m, launches, killed } = manager({ alive: () => true });
      expect(await m.start()).toBe('started');
      expect(launches).toHaveLength(1);
      expect(killed).toEqual([]);
    });

    it('replaces a helper of another version: asks it to quit, then starts the new one', async () => {
      await writeHelper({ pid: 4242, script: 'old000000000' });
      const stop = join(tray, 'stop');
      let sawStop = false;
      const { m, launches, killed } = manager({
        alive: (pid) => {
          if (pid !== 4242) return false;
          if (existsSync(stop)) sawStop = true;
          return !sawStop;
        },
      });
      expect((await m.status()).outdated).toBe(true);
      expect(await m.start()).toBe('started');
      expect(sawStop).toBe(true);
      expect(killed).toEqual([]);
      expect(launches).toHaveLength(1);
      // The flag is gone before the new helper starts, or it would quit at once.
      expect(existsSync(stop)).toBe(false);
    });

    it('respects "Quit tray" from this session unless forced; an older one is forgotten', async () => {
      const first = manager();
      await mkdir(tray, { recursive: true });
      await writeFile(join(tray, 'quit.json'), JSON.stringify({ at: iso(Date.now() + 1) }));
      expect(await first.m.start()).toBe('user-quit');
      expect(first.launches).toHaveLength(0);
      expect((await first.m.status()).userQuit).toBe(true);
      expect(await first.m.start({ force: true })).toBe('started');
      expect(existsSync(join(tray, 'quit.json'))).toBe(false);

      await writeFile(join(tray, 'quit.json'), JSON.stringify({ at: iso(Date.now() - 60_000) }));
      const next = manager();
      expect(await next.m.start()).toBe('started');
    });

    it('does not start while another start holds the lock', async () => {
      await mkdir(tray, { recursive: true });
      await writeFile(join(tray, 'start.lock'), '1');
      const { m, launches } = manager();
      expect(await m.start()).toBe('busy');
      expect(launches).toHaveLength(0);
    });

    it('macOS: osascript with the JavaScript helper', async () => {
      const { m, launches } = manager({ platform: 'darwin', which: (n) => (n === 'osascript' ? '/usr/bin/osascript' : null) });
      expect(await m.start()).toBe('started');
      const script = join(tray, 'tray-mac.js');
      expect(launches[0]).toMatchObject({ file: '/usr/bin/osascript', args: ['-l', 'JavaScript', script] });
      expect(await readFile(script, 'utf8')).toContain(`var DIR = ${jsString(tray)};`);
    });

    it('Linux: needs yad; then sh runs the helper beside its menus', async () => {
      const none = manager({ platform: 'linux', which: () => null });
      expect(none.m.supported).toBe(false);
      expect(none.m.reason).toBe('no-yad');
      expect(await none.m.start()).toBe('unsupported');
      expect(none.launches).toHaveLength(0);
      expect(manager({ platform: 'freebsd' as NodeJS.Platform }).m.reason).toBe('platform');

      const { m, launches } = manager({ platform: 'linux', which: (n) => (n === 'yad' ? '/usr/bin/yad' : null) });
      expect(await m.start()).toBe('started');
      expect(launches[0]).toMatchObject({ file: '/bin/sh', args: [join(tray, 'tray-linux.sh'), 'run'] });
      expect(existsSync(join(tray, 'linux.txt'))).toBe(true);
      expect(existsSync(join(tray, 'ring-none.svg'))).toBe(true);
    });
  });

  describe('stop', () => {
    it('writes the stop flag even when no helper runs', async () => {
      const { m } = manager();
      await m.stop();
      expect(JSON.parse(await readFile(join(tray, 'stop'), 'utf8')).at).toEqual(expect.any(String));
    });

    it('waits for the helper to quit on the flag', async () => {
      await writeHelper({ pid: 4242 });
      const { m, killed } = manager({ alive: (pid) => pid === 4242 && !existsSync(join(tray, 'stop')) });
      await m.stop();
      expect(killed).toEqual([]);
    });

    it('ends a helper that ignores the flag, but never a stale pid', async () => {
      await writeHelper({ pid: 4242 });
      const live = manager({ alive: () => true });
      await live.m.stop();
      expect(live.killed).toEqual([4242]);
      expect(existsSync(helperFile())).toBe(false);

      await writeHelper({ pid: 4343, beat: iso(Date.now() - 10 * 60_000) });
      const stale = manager({ alive: () => true });
      await stale.m.stop();
      expect(stale.killed).toEqual([]);
    });
  });

  it('cleanEnv drops Antigravity and ZeroG variables only', () => {
    expect(cleanEnv({ PATH: '/bin', ELECTRON_RUN_AS_NODE: '1', ANTIGRAVITY_SOCK: 'x', zerog_token: 't', VSCODE_PID: '1', LANG: 'de_DE.UTF-8' })).toEqual({ PATH: '/bin', LANG: 'de_DE.UTF-8' });
  });

  it('account names reach the helpers as data, never as script text', async () => {
    const hostile = makeState({ accounts: accountsResponse({ accounts: [record(A, { note: HOSTILE }), record(B, { note: HOSTILE })] }) });
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const { m } = manager({ platform, which: () => '/usr/bin/x' });
      await m.publish(hostile);
      await m.start({ force: true });
      const script = await readFile(m.scriptFile, 'utf8');
      expect(script, platform).not.toContain('Remove-Item -Recurse C:');
      expect(script, platform).not.toContain('whoami');
      await rm(tray, { recursive: true, force: true });
    }
    expect(JSON.parse(await readFile(join(zerog, 'tray-state.json'), 'utf8')).accounts[0].label).toBe(HOSTILE);
    expect(HOSTILE.length).toBeLessThanOrEqual(60);
  });
});

// ── Generated scripts ───────────────────────────────────────────────────

const HOSTILE_DIR_WIN = `C:\\Users\\O'Brien ${RSQUO}x$(calc)\`\\.zerog\\tray`;
const HOSTILE_DIR_POSIX = `/Users/o'brien "x" $(id) \`id\` ${RSQUO}/.zerog/tray`;
const HOSTILE_LABELS = { ...DEFAULT_TRAY_LABELS, confirmTitle: `l'appli ${RSQUO}x${RSQUO} "q" $(calc) \`whoami\``, quit: 'Beenden ✓' };

describe('script literals', () => {
  it('quotes for PowerShell, JavaScript and sh', () => {
    expect(psQuote(`it's ${RSQUO}x${RSQUO}`)).toBe(`'it''s ${RSQUO}${RSQUO}x${RSQUO}${RSQUO}'`);
    expect(jsString(`a"b\\c ${RSQUO}`)).toBe('"a\\"b\\\\c \\u2019"');
    expect(shQuote(`it's $(x)`)).toBe(`'it'\\''s $(x)'`);
  });

  it('refuses a folder with a line break', () => {
    expect(() => windowsTrayScript({ dir: 'C:\\a\nb', labels: DEFAULT_TRAY_LABELS })).toThrow(/line break/);
    expect(() => macTrayScript({ dir: '/a\nb', root: '/a', labels: DEFAULT_TRAY_LABELS })).toThrow(/line break/);
    expect(() => linuxTrayScript({ dir: '/a\rb', root: '/a' })).toThrow(/line break/);
  });
});

/** Parses a script with PowerShell's own parser; returns the errors and the values of the generated assignments. */
function psParse(file: string): { errors: string[]; values: Record<string, string> } {
  const code = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
$errors = $null
$tokens = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($env:ZEROG_TEST_FILE, [ref]$tokens, [ref]$errors)
$values = @{}
foreach ($a in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] }, $false)) {
  $name = $a.Left.Extent.Text
  if ($name -in @('$Dir', '$ScriptId', '$DefaultLabelsJson')) { $values[$name.Substring(1)] = [string]$a.Right.Expression.Value }
}
ConvertTo-Json -Compress -InputObject @{ errors = @($errors | ForEach-Object { '{0}:{1} {2}' -f $_.Extent.StartLineNumber, $_.Extent.StartColumnNumber, $_.Message }); values = $values }`;
  const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], {
    env: { ...process.env, ZEROG_TEST_FILE: file },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `powershell exited with ${r.status}`);
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop()!) as { errors: string[]; values: Record<string, string> };
}

describe('Windows helper script', () => {
  const script = windowsTrayScript({ dir: HOSTILE_DIR_WIN, labels: HOSTILE_LABELS });

  it('carries the folder and the labels as single-quoted literals', () => {
    expect(script.split('\r\n').slice(0, 5)).toEqual([
      expect.stringMatching(/^# Written by ZeroG-AGY-Toolkit/),
      'param([string]$Lnk)',
      `$Dir = ${psQuote(HOSTILE_DIR_WIN)}`,
      `$ScriptId = '${WIN_SCRIPT_ID}'`,
      `$DefaultLabelsJson = ${psQuote(JSON.stringify(HOSTILE_LABELS))}`,
    ]);
    // Every quote of the hostile values is doubled: no single-quoted literal ends early.
    expect(script).toContain(`O''Brien ${RSQUO}${RSQUO}x$(calc)`);
    expect(script).not.toMatch(/\$\{/);
  });

  it.skipIf(!onWindows)('parses without errors, and the values read back exactly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-tray-ps-'));
    try {
      const file = join(dir, 'tray-win.ps1');
      await writeFile(file, `\ufeff${script}`);
      const { errors, values } = psParse(file);
      expect(errors).toEqual([]);
      expect(values.Dir).toBe(HOSTILE_DIR_WIN);
      expect(values.ScriptId).toBe(WIN_SCRIPT_ID);
      expect(JSON.parse(values.DefaultLabelsJson!)).toEqual(HOSTILE_LABELS);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('macOS helper script', () => {
  const opts = { dir: HOSTILE_DIR_POSIX, root: '/Users/o\'brien "x"/.zerog', labels: HOSTILE_LABELS };
  const script = macTrayScript(opts);

  it('is JavaScript that compiles, and ASCII only', () => {
    expect(() => new Script(script, { filename: 'tray-mac.js' })).not.toThrow();
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(script)).toBe(true);
    expect(script).toContain('ObjC.registerSubclass');
    expect(script).toContain("setActivationPolicy(1)");
  });

  it('carries the folders and the labels as string literals that read back exactly', () => {
    const ctx = createContext({});
    runInContext(macTrayHeader(opts), ctx);
    expect(runInContext('DIR', ctx)).toBe(opts.dir);
    expect(runInContext('ROOT', ctx)).toBe(opts.root);
    expect(runInContext('SCRIPT_ID', ctx)).toBe(MAC_SCRIPT_ID);
    expect(runInContext('JSON.stringify(DEFAULT_LABELS)', ctx)).toBe(JSON.stringify(HOSTILE_LABELS));
  });

  it('never puts the token on a command line, and runs no shell', () => {
    const curl = script.slice(script.indexOf("runTask('/usr/bin/curl', ["));
    const argv = curl.slice(0, curl.indexOf(']'));
    expect(argv).toContain("'-K', '-'");
    expect(argv).not.toContain('token');
    expect(script).not.toContain('doShellScript');
  });
});

describe('Linux helper script', () => {
  const opts = { dir: HOSTILE_DIR_POSIX, root: "/Users/o'brien/.zerog" };
  const script = linuxTrayScript(opts);

  it('carries the folders as single-quoted words', () => {
    expect(linuxTrayHeader(opts).split('\n').slice(-3)).toEqual([`DIR=${shQuote(opts.dir)}`, `ROOT=${shQuote(opts.root)}`, expect.stringMatching(/^SCRIPT_ID='[0-9a-f]{12}'$/)]);
    expect(script.startsWith('#!/bin/sh\n')).toBe(true);
    expect(script).not.toContain('\r');
    // The token reaches curl on its standard input (-K -), not in its arguments.
    const curl = script.split('\n').find((l) => l.includes('| curl '))!;
    expect(curl.slice(curl.indexOf('| curl '))).not.toContain('$token');
    expect(curl).toContain('-K -');
  });

  it.skipIf(onWindows)('is valid sh, and the folders read back exactly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-tray-sh-'));
    try {
      const file = join(dir, 'tray-linux.sh');
      await writeFile(file, script);
      expect(spawnSync('/bin/sh', ['-n', file], { encoding: 'utf8' }).status).toBe(0);
      const r = spawnSync('/bin/sh', ['-c', `${linuxTrayHeader(opts)}\nprintf '%s\\n%s' "$DIR" "$ROOT"`], { encoding: 'utf8' });
      expect(r.stdout).toBe(`${opts.dir}\n${opts.root}`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('renders menus where names cannot add items, commands or markup', () => {
    const s = makeState({
      accounts: accountsResponse({ accounts: [record(A), record(B, { note: HOSTILE }), record(C, { note: `${HOSTILE}2` })], vault: { supported: true, saved: [B, C], backup: false } }),
      antigravity: { path: '/opt/Antigravity/antigravity', args: ['--remote-debugging-port=0'] },
    });
    const text = linuxText(s, { icon: '/home/u/.zerog/tray/ring-31-amber.svg', now: NOW });
    const lines = text.trimEnd().split('\n');
    const kv = Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    // One line per key: a name cannot start a line of its own.
    expect(lines.every((l) => /^[a-z0-9:-]+=/.test(l))).toBe(true);
    for (const mode of ['online', 'offline']) {
      const items = kv[`menu-${mode}`]!.split('|');
      for (const item of items) {
        const parts = item.split('!');
        expect(parts.length, item).toBeLessThanOrEqual(2);
        if (parts.length === 2) expect(parts[1], item).toMatch(/^sh \.\/tray-linux\.sh (switch [0-9a-f]{12}|open|refresh|quit)$/);
      }
      const switches = items.filter((i) => i.includes('!sh ./tray-linux.sh switch '));
      expect(switches.length, mode).toBe(mode === 'online' ? 2 : 0);
    }
    expect(kv[`confirm:${B}`]).toContain('&lt;b&gt;&amp;');
    expect(kv[`confirm:${B}`]).not.toMatch(/<b>/);
    expect(kv.exe).toBe('/opt/Antigravity/antigravity');
    expect(kv.args).toBe('--remote-debugging-port=0');
    expect(kv.failed1! + '{reason}' + kv.failed2!).toBe(DEFAULT_TRAY_LABELS.switchFailed);
  });

  it('draws the ring in the colour of what is left', () => {
    expect(ringSvg(null).name).toBe('ring-none.svg');
    expect(ringSvg(0.72).name).toBe('ring-72-blue.svg');
    expect(ringSvg(0.5).name).toBe('ring-50-amber.svg');
    expect(ringSvg(0.05).name).toBe('ring-5-red.svg');
    expect(ringSvg(1).svg).not.toContain('dasharray');
    expect(ringSvg(0).svg).not.toContain('#4285f4');
  });
});

// ── The Windows helper itself (its functions, without the message loop) ──

describe.skipIf(!onWindows)('Windows helper at work', () => {
  it('builds the menu from the state file and asks ZeroG to switch, confirming running tasks', async () => {
    const home = await mkdtemp(join(tmpdir(), 'zerog-tray-run-'));
    const root = join(home, '.zerog');
    const dir = join(root, 'tray');
    await mkdir(dir, { recursive: true });
    const now = Date.now();
    const state = buildTrayState({
      accounts: accountsResponse({}, now),
      quota: liveQuota(now),
      locale: 'en',
      now,
      today: { tokens: 1500, cost: { amount: 0.5, currency: 'USD' } },
    });
    state.accounts[1]!.label = "Bob's & <work>";
    await writeFile(join(root, 'tray-state.json'), JSON.stringify(state));
    const seen: { auth?: string; type?: string; body: string }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (d: Buffer) => (body += d.toString('utf8')));
      req.on('end', () => {
        seen.push({ auth: req.headers.authorization, type: req.headers['content-type'], body });
        res.setHeader('content-type', 'application/json');
        res.statusCode = seen.length === 1 ? 409 : 202;
        res.end(JSON.stringify(seen.length === 1 ? { error: '2 task(s) are running', code: 'tasks_running' } : { job: { id: 'j' } }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const token = 'abcdef0123456789abcdef0123456789';
    await writeFile(join(root, 'endpoint.json'), JSON.stringify({ v: 1, port, token, pid: process.pid, version: 'test', at: iso(now), node: process.execPath, runAsNode: false }));
    const script = windowsTrayScript({ dir, labels: DEFAULT_TRAY_LABELS });
    const cut = script.indexOf('$Notify = $null');
    expect(cut).toBeGreaterThan(0);
    const harness = `${script.slice(0, cut)}
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Net.Http
$Menu = New-Object System.Windows.Forms.ContextMenuStrip
$Notify = New-Object System.Windows.Forms.NotifyIcon
Update-Tray $true
Build-TrayMenu
function Out-TrayItems($Items, $Depth) {
  foreach ($i in $Items) {
    if ($i -is [System.Windows.Forms.ToolStripSeparator]) { ('  ' * $Depth) + '---'; continue }
    $mark = '- '
    if ($i.Enabled) { $mark = '+ ' }
    ('  ' * $Depth) + $mark + $i.Text
    if ($i.DropDownItems.Count) { Out-TrayItems $i.DropDownItems ($Depth + 1) }
  }
}
Out-TrayItems $Menu.Items 0
'tooltip=' + [System.Windows.Forms.NotifyIcon].GetField('text', [Reflection.BindingFlags]'NonPublic,Instance').GetValue($Notify)
'icon=' + $Notify.Icon.Width
$ep = Get-TrayEndpoint
$r = Send-TraySwitch $ep '${B}' $false
'first=' + $r.status + ' ' + $r.code + ' ' + $r.error
$r = Send-TraySwitch $ep '${B}' $true
'second=' + $r.status
Remove-Item -LiteralPath $EndpointPath
'offline:'
Build-TrayMenu
Out-TrayItems $Menu.Items 0
`;
    const file = join(dir, 'harness.ps1');
    await writeFile(file, `\ufeff${harness}`);
    try {
      const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
      child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')));
      const code = await new Promise<number | null>((r) => child.on('close', r));
      expect(err).toBe('');
      expect(code).toBe(0);
      const lines = out.trim().split(/\r?\n/);
      expect(lines.slice(0, 5)).toEqual([
        '- aa***@example.com · Ultra',
        expect.stringMatching(/^\+ {5}Gemini · 5h 72% · resets .+$/),
        '+     Gemini · weekly 90%',
        '+     Claude · 5h 31%',
        expect.stringMatching(/^\+ Today: 1\.5K tokens, about \$0\.50$/),
      ]);
      expect(lines).toContain('---');
      expect(lines).toContain('+ Switch to');
      // "&" is doubled so WinForms does not take it for a keyboard accelerator.
      expect(lines).toContain("  + Bob's && <work> · Pro — Gemini 40% · read 5 min ago");
      expect(lines).toContain('  - cc***@example.com · no saved sign-in');
      expect(lines).toContain('- Open Antigravity');
      expect(lines).toContain('+ Quit tray');
      expect(lines).toContain('tooltip=ZeroG · aa***@example.com · Claude 5h 31%');
      expect(lines).toContain('icon=32');
      expect(lines).toContain('first=409 tasks_running 2 task(s) are running');
      expect(lines).toContain('second=202');
      // ZeroG gone (Antigravity closed): the last figures stay, with their age, and switching waits.
      const offline = lines.slice(lines.indexOf('offline:') + 1);
      expect(offline.slice(0, 2)).toEqual(['- aa***@example.com · Ultra', '- ZeroG is not running: last known figures']);
      expect(offline).toContain('-     read just now');
      expect(offline).toContain('  - Open Antigravity to switch accounts');
      expect(offline).toContain("  - Bob's && <work> · Pro — Gemini 40% · read 5 min ago");
      expect(seen.map((s) => [s.auth, s.type, JSON.parse(s.body)])).toEqual([
        [`Bearer ${token}`, 'application/json; charset=utf-8', { to: B, mode: 'switch', confirm: true, force: false }],
        [`Bearer ${token}`, 'application/json; charset=utf-8', { to: B, mode: 'switch', confirm: true, force: true }],
      ]);
    } finally {
      server.close();
      await rm(home, { recursive: true, force: true });
    }
  });

  // Started the real way (through Explorer, out of this process tree), it shows a tray icon for a
  // few seconds and needs a desktop session: only on request, ZEROG_TRAY_LIVE=1.
  it.skipIf(process.env.ZEROG_TRAY_LIVE !== '1')('runs, beats and quits on the stop flag', async () => {
    const home = await mkdtemp(join(tmpdir(), 'zerog-tray-live-'));
    const root = join(home, '.zerog');
    try {
      const m = new TrayManager({ stateDir: root, platform: 'win32', log: quiet, stopWaitMs: 8_000 });
      await m.publish(makeState({ now: Date.now() }));
      expect(await m.start()).toBe('started');
      let status = await m.status();
      for (let i = 0; i < 75 && !status.running; i++) {
        await new Promise((r) => setTimeout(r, 200));
        status = await m.status();
      }
      expect(status.running).toBe(true);
      expect(await m.start()).toBe('running');
      await m.stop();
      expect((await m.status()).running).toBe(false);
      expect(await readFile(join(root, 'tray', 'helper.log'), 'utf8')).toMatch(/started, pid \d+[\s\S]*stopped/);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('tray labels in every language', () => {
  const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  it('has every key with the same placeholders as English, and no plural syntax', async () => {
    const { TRAY_LABELS, trayWindowNames } = await import('../src/tray/labels');
    const { LOCALES } = await import('../src/shared/api');
    for (const locale of LOCALES) {
      const labels = TRAY_LABELS[locale];
      expect(Object.keys(labels).sort(), locale).toEqual([...TRAY_LABEL_KEYS].sort());
      for (const key of TRAY_LABEL_KEYS) {
        expect(labels[key].trim(), `${locale}.${key}`).not.toBe('');
        expect(holes(labels[key]), `${locale}.${key}`).toEqual(holes(DEFAULT_TRAY_LABELS[key]));
        expect(labels[key], `${locale}.${key}`).not.toMatch(/plural,|[\r\n]/);
      }
      expect(Object.values(trayWindowNames(locale)).every((v) => v.length > 0)).toBe(true);
    }
  });
});
