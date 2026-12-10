import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { writeFileAtomic } from '../server/store/atomic.js';
import { killProcessTree } from '../platform/process-tree.js';

/**
 * Starting Antigravity in "enhanced mode" = with `--remote-debugging-port=0`
 * (Chromium picks a free loopback port). Two ways, both explicit user actions:
 *   - relaunch once: quit Antigravity gracefully, start it again with the flag;
 *   - shortcuts: add the flag to the user's Antigravity shortcuts, with a backup
 *     and a restore script the uninstaller also runs.
 * On macOS the same two ways exist, the macOS way: the relaunch helper is a
 * shell script, and instead of editing shortcuts ZeroG can put a small
 * "Antigravity (ZeroG)" launcher in ~/Applications.
 * Antigravity's installation folder is never modified.
 */

export const DEBUG_FLAG = '--remote-debugging-port=0';
const FLAG_PATTERN = '--remote-debugging-port';

export interface ShortcutInfo {
  path: string;
  kind: 'desktop' | 'desktop-all' | 'start-menu' | 'start-menu-all' | 'taskbar' | 'launcher';
  target: string;
  arguments: string;
  enhanced: boolean;
}

export interface ShortcutResult {
  path: string;
  ok: boolean;
  changed: boolean;
  error?: string;
  note?: string;
}

export interface ManifestEntry {
  path: string;
  /** The arguments before ZeroG first changed the shortcut. */
  original: string;
  backup: string | null;
  at: string;
  /**
   * The flags ZeroG added and takes back on restore, exactly. Missing in manifests written by
   * 0.6.2 and earlier: there, ZeroG's kind of flag that `original` did not have counts as added.
   */
  added?: string[];
}

/** What starts Antigravity in enhanced mode for good: Windows shortcuts, or the macOS launcher. */
export interface LaunchShortcuts {
  readonly supported: boolean;
  list(maxAgeMs?: number): Promise<ShortcutInfo[]>;
  managed(): Promise<ManifestEntry[]>;
  declined(): Promise<boolean>;
  /** Called on its own when the translation needs enhanced mode; only Windows changes anything here. */
  ensure(): Promise<ShortcutResult[]>;
  apply(): Promise<ShortcutResult[]>;
  /**
   * Brings the launch flags on what ZeroG already made or changed in line with the current ones
   * (the proxy settings, the relay's port). Never adds enhanced mode where it is not.
   */
  refresh(): Promise<ShortcutResult[]>;
  restore(): Promise<ShortcutResult[]>;
}

// ── The flags ZeroG puts on a shortcut ────────────────────────────────

const PROXY_FLAG_PREFIX = '--proxy-server=';
const HTTP1_FLAG = '--disable-http2';
/** ZeroG's kind of flag: what it may have added to a shortcut (enhanced mode, the standalone proxy). */
const isZerogKind = (t: string) => t === DEBUG_FLAG || t === HTTP1_FLAG || t.startsWith(PROXY_FLAG_PREFIX);
const argTokens = (args: string) => args.split(/\s+/).filter(Boolean);
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameList = (a: readonly string[] | undefined, b: readonly string[]) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

/** Takes the last whole occurrence of `flag` out of a shortcut's arguments (ZeroG appends its own at the end). */
export function removeLastFlag(args: string, flag: string): string {
  let last: RegExpExecArray | null = null;
  for (const m of args.matchAll(new RegExp(`(^|\\s+)${escapeRegExp(flag)}(?=\\s|$)`, 'g'))) last = m;
  if (!last) return args;
  return `${args.slice(0, last.index)}${args.slice(last.index + last[0].length)}`.trim();
}

/** The flags ZeroG added to a shortcut: as recorded, or for an older manifest, its kind of flag `original` lacked. */
export function zerogAddedFlags(entry: Pick<ManifestEntry, 'original' | 'added'> | undefined, current: string): string[] {
  if (!entry) return [];
  if (Array.isArray(entry.added)) return entry.added.filter((t): t is string => typeof t === 'string');
  const before = new Set(argTokens(entry.original ?? ''));
  return argTokens(current).filter((t) => isZerogKind(t) && !before.has(t));
}

/**
 * A shortcut's arguments with ZeroG's flags as `wanted` says: what ZeroG added before comes
 * off, then each wanted flag the arguments do not already have goes on the end. The user's own
 * flags stay, are never doubled, and their own debugging port is never overridden.
 */
export function planShortcut(current: string, entry: Pick<ManifestEntry, 'original' | 'added'> | undefined, wanted: readonly string[]): { args: string; added: string[] } {
  let base = current.trim();
  for (const flag of zerogAddedFlags(entry, current)) base = removeLastFlag(base, flag);
  const have = argTokens(base);
  const ownPort = have.some((t) => t === FLAG_PATTERN || t.startsWith(`${FLAG_PATTERN}=`));
  const added = wanted.filter((f, i) => wanted.indexOf(f) === i && !have.includes(f) && !(ownPort && f.startsWith(FLAG_PATTERN)));
  return { args: [base, ...added].filter(Boolean).join(' '), added };
}

const POWERSHELL = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell';

/** Runs a PowerShell snippet; `input` travels as JSON in an environment variable, never on the command line. */
export function runPowerShell(script: string, input: unknown = null, timeoutMs = 20_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const prelude = "$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n";
    const encoded = Buffer.from(prelude + script, 'utf16le').toString('base64');
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      env: { ...process.env, ZEROG_PS_INPUT: JSON.stringify(input) },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')));
    const timer = setTimeout(() => {
      // The whole tree: a script that started a program of its own must not leave it running.
      killProcessTree(child);
      reject(new Error('PowerShell timed out'));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error((err.trim() || `PowerShell exited with ${code}`).split('\n')[0]!.slice(0, 300)));
    });
  });
}

function parseJsonArray<T>(text: string): T[] {
  const line = text.split(/\r?\n/).filter(Boolean).pop() ?? '[]';
  const value = JSON.parse(line) as unknown;
  return Array.isArray(value) ? (value as T[]) : value ? [value as T] : [];
}

// ── Antigravity executable ────────────────────────────────────────────

let exeCache: { at: number; value: string | null } | undefined;

/**
 * Inside Antigravity the sidecar *is* Antigravity.exe (run as Node), so
 * process.execPath is the answer. Elsewhere (development) the running
 * process list is asked.
 */
export async function findAntigravityExe(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<string | null> {
  if (env.ZEROG_ANTIGRAVITY_EXE) return env.ZEROG_ANTIGRAVITY_EXE;
  // On macOS what gets started is the app bundle, not the binary inside it.
  if (platform === 'darwin') return findAntigravityApp(env);
  if (/^antigravity(\.exe)?$/i.test(basename(process.execPath))) return process.execPath;
  if (platform === 'linux') {
    // The places the .deb, .rpm and tarball put it, then a launcher on PATH.
    const home = env.HOME || '';
    for (const p of ['/usr/share/antigravity/antigravity', '/opt/Antigravity/antigravity', '/opt/antigravity/antigravity', home && join(home, '.local', 'share', 'antigravity', 'antigravity'), '/usr/bin/antigravity', '/usr/local/bin/antigravity']) if (p && existsSync(p)) return p;
    return null;
  }
  if (process.platform !== 'win32') return null;
  if (exeCache && Date.now() - exeCache.at < 60_000) return exeCache.value;
  let value: string | null = null;
  try {
    const out = await runPowerShell(
      "$p = Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | Where-Object { $_.ExecutablePath } | Select-Object -First 1 -ExpandProperty ExecutablePath\nConvertTo-Json -InputObject @($p) -Compress",
      null,
      10_000,
    );
    value = parseJsonArray<string>(out)[0] ?? null;
  } catch {
    value = null;
  }
  if (!value) {
    const guess = join(env.LOCALAPPDATA || '', 'Programs', 'Antigravity', 'Antigravity.exe');
    if (env.LOCALAPPDATA && existsSync(guess)) value = guess;
  }
  exeCache = { at: Date.now(), value };
  return value;
}

// ── One-time relaunch ─────────────────────────────────────────────────

export interface ExtraLaunchFlags {
  /** Additional Chromium flags beyond --remote-debugging-port=0 (e.g. --proxy-server=..., --disable-http2). */
  args: string[];
  /** Pass GODEBUG=http2client=0 when starting Antigravity. */
  forceHttp1?: boolean;
}

export interface RelaunchOptions {
  /** Extra CLI flags appended after --remote-debugging-port=0. */
  extraArgs?: string[];
  /** Extra environment variables passed to the relaunched Antigravity process. */
  extraEnv?: Record<string, string>;
}

const SAFE_FLAG = /^--[a-z0-9-]+(?:=[^\s"'\r\n\0]+)?$/i;
function cleanExtraArgs(args: readonly string[] | undefined): string[] {
  return (args ?? []).filter((a) => a !== DEBUG_FLAG && SAFE_FLAG.test(a));
}

const RELAUNCH_SCRIPT = String.raw`param([string]$Exe, [string]$Log, [string]$Flags = '${DEBUG_FLAG}', [string]$ForceHttp1 = '0')
$ErrorActionPreference = 'Continue'
function Write-Log([string]$m) { Add-Content -LiteralPath $Log -Value ("{0} {1}" -f (Get-Date).ToString('o'), $m) -Encoding UTF8 }
$exePath = [IO.Path]::GetFullPath($Exe)
$name = [IO.Path]::GetFileNameWithoutExtension($exePath)
function Get-Running { @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -ieq $exePath) } catch { $false } }) }
Write-Log "start"
Start-Sleep -Milliseconds 800
$windows = @(Get-Running | Where-Object { $_.MainWindowHandle -ne 0 })
foreach ($p in $windows) { [void]$p.CloseMainWindow() }
Write-Log ("asked {0} window(s) to close" -f $windows.Count)
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Running).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
if ((Get-Running).Count -gt 0) { Write-Log "aborted: Antigravity is still running (a save or quit prompt may be open)"; exit 2 }
foreach ($k in @(Get-ChildItem env: | Where-Object { $_.Name -eq 'ELECTRON_RUN_AS_NODE' -or $_.Name -like 'ELECTRON_*' -or $_.Name -like 'ANTIGRAVITY_*' -or $_.Name -like 'ZEROG_*' } | ForEach-Object { $_.Name })) { Remove-Item -LiteralPath "env:$k" -ErrorAction SilentlyContinue }
if ($ForceHttp1 -eq '1') { $env:GODEBUG = 'http2client=0' }
Start-Process -FilePath $exePath -ArgumentList $Flags -WorkingDirectory (Split-Path -Parent $exePath)
Write-Log "launched"
`;

export interface RelaunchRecord {
  at: string;
  line: string;
}

/**
 * Quits Antigravity the way the user would (close its windows: save prompts
 * still appear) and starts it again in enhanced mode (plus any global proxy /
 * HTTP/1.1 flags). Supported on Windows, macOS and Linux.
 */
export async function relaunchEnhanced(exe: string, stateDir: string, platform: NodeJS.Platform = process.platform, opts: RelaunchOptions = {}): Promise<void> {
  if (platform === 'darwin') return relaunchMac(exe, stateDir, opts);
  if (platform === 'linux') return relaunchLinux(exe, stateDir, opts);
  if (platform !== 'win32') throw new Error('relaunch is only available on Windows, macOS and Linux');
  const flags = [DEBUG_FLAG, ...cleanExtraArgs(opts.extraArgs)].join(' ');
  const forceHttp1 = opts.extraEnv?.GODEBUG?.includes('http2client=0') ? '1' : '0';
  await startDetachedScript(stateDir, 'relaunch', RELAUNCH_SCRIPT, {
    Exe: exe,
    Log: join(stateDir, 'relaunch.log'),
    Flags: flags,
    ForceHttp1: forceHttp1,
  });
}

/**
 * Runs a PowerShell script that has to outlive Antigravity (and so this sidecar): written to
 * the state folder and started by a short PowerShell with `Start-Process`, hidden, with none of
 * Antigravity's or ZeroG's environment variables.
 *
 * That outlives Antigravity. Node puts the children it starts into a job object that ends
 * them when this sidecar exits, but the job lets their own children leave it, so the script
 * the short PowerShell starts is in no job that closes with Antigravity; its parent is gone a
 * moment later, so nothing that ends a process tree reaches it either. Starting PowerShell
 * detached from here instead does not work: without a console it quits before running the
 * script.
 *
 * Until 0.6.7 this went through a shortcut opened by Explorer. Security software treats a
 * shortcut that runs hidden PowerShell as malware: it blocked the switch, and Explorer said the
 * shortcut had no app to open it. No shortcut is written any more.
 */
export async function startDetachedScript(stateDir: string, name: string, scriptText: string, params: Record<string, string>, run: (script: string, input: unknown) => Promise<string> = runPowerShell): Promise<void> {
  // Each value is quoted on a command line: a quote, a line break or a trailing backslash (which
  // would escape the closing quote) could split it into extra arguments.
  for (const v of Object.values(params)) if (/["\r\n]|\\$/.test(v)) throw new Error('a path contains a quote, a line break or a trailing backslash');
  await mkdir(stateDir, { recursive: true });
  const script = join(stateDir, `${name}.ps1`);
  await writeFileAtomic(script, `\ufeff${scriptText}`);
  await removeOldLaunchers(stateDir, name);
  const named = Object.entries(params).map(([k, v]) => ` -${k} "${v}"`).join('');
  const args = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${script}"${named}`;
  await run(START_DETACHED, { file: POWERSHELL, args, cwd: stateDir });
}

/** Starts the script hidden, outside this sidecar's job, with none of Antigravity's or ZeroG's variables. */
const START_DETACHED = String.raw`$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
foreach ($k in @(Get-ChildItem env: | Where-Object { $_.Name -match '^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_)' } | ForEach-Object { $_.Name })) { Remove-Item -LiteralPath "env:$k" }
$p = Start-Process -FilePath $in.file -ArgumentList $in.args -WorkingDirectory $in.cwd -WindowStyle Hidden -PassThru
ConvertTo-Json -InputObject @($p.Id) -Compress`;

/** Shortcuts the launcher of 0.6.7 and earlier left behind (security software may have blocked them). */
async function removeOldLaunchers(dir: string, name: string): Promise<void> {
  const prefix = `${name}-`;
  for (const file of await readdir(dir).catch(() => [] as string[])) {
    if (file.startsWith(prefix) && /^\d+\.lnk$/i.test(file.slice(prefix.length))) await rm(join(dir, file), { force: true }).catch(() => {});
  }
}

export async function lastRelaunch(stateDir: string): Promise<RelaunchRecord | null> {
  const text = await readFile(join(stateDir, 'relaunch.log'), 'utf8').catch(() => '');
  const line = text.replace(/^\ufeff/, '').trim().split(/\r?\n/).pop();
  if (!line) return null;
  const space = line.indexOf(' ');
  return { at: line.slice(0, space), line: line.slice(space + 1) };
}

// ── Shortcuts ─────────────────────────────────────────────────────────

const LIST_SCRIPT = String.raw`$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$sh = New-Object -ComObject WScript.Shell
if ($in -and $in.roots) {
  $dirs = @($in.roots | ForEach-Object { @{ kind = $_.kind; path = $_.path } })
} else {
  $dirs = @(
    @{ kind = 'desktop'; path = [Environment]::GetFolderPath('Desktop') },
    @{ kind = 'desktop-all'; path = [Environment]::GetFolderPath('CommonDesktopDirectory') },
    @{ kind = 'start-menu'; path = [Environment]::GetFolderPath('Programs') },
    @{ kind = 'start-menu-all'; path = [Environment]::GetFolderPath('CommonPrograms') },
    @{ kind = 'taskbar'; path = (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar') }
  )
}
$out = New-Object System.Collections.ArrayList
foreach ($d in $dirs) {
  if (-not $d.path -or -not (Test-Path -LiteralPath $d.path)) { continue }
  foreach ($f in @(Get-ChildItem -LiteralPath $d.path -Filter *.lnk -Recurse -Depth 2 -ErrorAction SilentlyContinue)) {
    try {
      $l = $sh.CreateShortcut($f.FullName)
      if ($l.TargetPath -and ([IO.Path]::GetFileName($l.TargetPath) -ieq 'Antigravity.exe')) {
        [void]$out.Add([pscustomobject]@{ path = $f.FullName; kind = $d.kind; target = $l.TargetPath; arguments = [string]$l.Arguments })
      }
    } catch {}
  }
}
ConvertTo-Json -InputObject @($out) -Compress`;

/** Sets the arguments ZeroG planned; a shortcut ZeroG had not changed before is backed up first. */
const SET_ARGS_SCRIPT = String.raw`$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$sh = New-Object -ComObject WScript.Shell
New-Item -ItemType Directory -Force -Path $in.backupDir | Out-Null
$results = New-Object System.Collections.ArrayList
foreach ($c in @($in.changes)) {
  try {
    $l = $sh.CreateShortcut($c.path)
    $orig = [string]$l.Arguments
    $backup = $null
    if ($c.backup) {
      $backup = Join-Path $in.backupDir ('{0}-{1}.lnk' -f [IO.Path]::GetFileNameWithoutExtension($c.path), [guid]::NewGuid().ToString('N').Substring(0, 8))
      Copy-Item -LiteralPath $c.path -Destination $backup -Force
    }
    $l.Arguments = [string]$c.args
    $l.Save()
    [void]$results.Add([pscustomobject]@{ path = $c.path; ok = $true; changed = $true; original = $orig; backup = $backup })
  } catch {
    [void]$results.Add([pscustomobject]@{ path = $c.path; ok = $false; changed = $false; error = $_.Exception.Message })
  }
}
ConvertTo-Json -InputObject @($results) -Compress`;

/**
 * Standalone restore script, also run by the ZeroG uninstaller (which writes its own copy first).
 * Takes off exactly the flags ZeroG added (the manifest's `added`; for a manifest from 0.6.2 or
 * earlier, ZeroG's kind of flag the original arguments lacked); the user's own stay.
 */
export const SHORTCUT_RESTORE_SCRIPT = String.raw`param([Parameter(Mandatory = $true)][string]$Manifest)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if (-not (Test-Path -LiteralPath $Manifest)) { '[]'; exit 0 }
$m = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$sh = New-Object -ComObject WScript.Shell
function Get-Tokens([string]$s) { @($s -split '\s+' | Where-Object { $_ }) }
function Test-ZerogFlag([string]$t) { ($t -ceq '${DEBUG_FLAG}') -or ($t -ceq '${HTTP1_FLAG}') -or $t.StartsWith('${PROXY_FLAG_PREFIX}', [StringComparison]::Ordinal) }
function Remove-LastFlag([string]$s, [string]$f) {
  $ms = [regex]::Matches($s, '(^|\s+)' + [regex]::Escape($f) + '(?=\s|$)')
  if ($ms.Count -eq 0) { return $s }
  $last = $ms[$ms.Count - 1]
  return $s.Remove($last.Index, $last.Length).Trim()
}
$results = New-Object System.Collections.ArrayList
foreach ($e in @($m.shortcuts)) {
  try {
    if (-not (Test-Path -LiteralPath $e.path)) { [void]$results.Add([pscustomobject]@{ path = $e.path; ok = $true; changed = $false; note = 'missing' }); continue }
    $l = $sh.CreateShortcut($e.path)
    $cur = [string]$l.Arguments
    if ($null -ne $e.added) {
      $added = @($e.added | ForEach-Object { [string]$_ })
    } else {
      $before = Get-Tokens ([string]$e.original)
      $added = @(Get-Tokens $cur | Where-Object { (Test-ZerogFlag $_) -and ($before -cnotcontains $_) })
    }
    $new = $cur
    foreach ($f in $added) { $new = Remove-LastFlag $new $f }
    if ($new -ceq $cur) { [void]$results.Add([pscustomobject]@{ path = $e.path; ok = $true; changed = $false; note = 'clean' }); continue }
    $l.Arguments = $new
    $l.Save()
    [void]$results.Add([pscustomobject]@{ path = $e.path; ok = $true; changed = $true })
  } catch {
    [void]$results.Add([pscustomobject]@{ path = $e.path; ok = $false; changed = $false; error = $_.Exception.Message })
  }
}
ConvertTo-Json -InputObject @($results) -Compress`;

export class ShortcutManager implements LaunchShortcuts {
  private cache: { at: number; list: ShortcutInfo[] } | undefined;
  private readonly manifest: string;
  private readonly restoreScript: string;
  private lock: Promise<unknown> = Promise.resolve();

  /**
   * @param roots folders to scan instead of the user's Desktop, Start menu and
   * taskbar pins (tests point this at temporary folders).
   */
  constructor(
    private readonly stateDir: string,
    private readonly roots?: { kind: ShortcutInfo['kind']; path: string }[],
    private readonly extraFlags?: () => ExtraLaunchFlags,
  ) {
    this.manifest = join(stateDir, 'shortcuts.json');
    this.restoreScript = join(stateDir, 'restore-shortcuts.ps1');
  }

  get supported(): boolean {
    return process.platform === 'win32';
  }

  async list(maxAgeMs = 60_000): Promise<ShortcutInfo[]> {
    if (!this.supported) return [];
    if (this.cache && Date.now() - this.cache.at < maxAgeMs) return this.cache.list;
    const raw = parseJsonArray<Omit<ShortcutInfo, 'enhanced'>>(await runPowerShell(LIST_SCRIPT, this.roots ? { roots: this.roots } : null));
    const list = raw.map((s) => ({ ...s, arguments: s.arguments ?? '', enhanced: (s.arguments ?? '').includes(FLAG_PATTERN) }));
    this.cache = { at: Date.now(), list };
    return list;
  }

  private async readManifest(): Promise<{ shortcuts: ManifestEntry[]; declined: boolean }> {
    try {
      const parsed = JSON.parse(await readFile(this.manifest, 'utf8')) as { shortcuts?: ManifestEntry[]; declined?: boolean };
      return { shortcuts: parsed.shortcuts ?? [], declined: parsed.declined === true };
    } catch {
      return { shortcuts: [], declined: false };
    }
  }

  private writeManifest(shortcuts: ManifestEntry[], declined: boolean): Promise<void> {
    return writeFileAtomic(this.manifest, JSON.stringify({ version: 2, flag: DEBUG_FLAG, declined, shortcuts }, null, 2));
  }

  /** apply, refresh and restore read and write the same shortcuts and manifest: one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  async managed(): Promise<ManifestEntry[]> {
    return (await this.readManifest()).shortcuts;
  }

  /** The user restored the shortcuts: ZeroG must not add the flag again on its own. */
  async declined(): Promise<boolean> {
    return (await this.readManifest()).declined;
  }

  /**
   * Keeps Antigravity's shortcuts in enhanced mode (first run, and after an
   * Antigravity update recreated them) unless the user restored them.
   */
  async ensure(): Promise<ShortcutResult[]> {
    if (!this.supported || (await this.declined())) return [];
    return this.apply();
  }

  /**
   * Puts enhanced mode and the current proxy flags on every Antigravity shortcut of the current
   * user: one already in enhanced mode gets the proxy flags too, and flags ZeroG added before
   * are replaced by the current ones.
   */
  async apply(): Promise<ShortcutResult[]> {
    if (!this.supported) throw new Error('shortcuts can only be changed on Windows');
    return this.serial(() => this.update(false));
  }

  async refresh(): Promise<ShortcutResult[]> {
    if (!this.supported) return [];
    return this.serial(() => this.update(true));
  }

  /** `onlyManaged`: just the shortcuts ZeroG changed before, and no enhanced mode where it is gone. */
  private async update(onlyManaged: boolean): Promise<ShortcutResult[]> {
    const manifest = await this.readManifest();
    // Runs at every start and proxy change: nothing of ZeroG's to update, no PowerShell.
    if (onlyManaged && !manifest.shortcuts.length) return [];
    const list = await this.list(0);
    const entries = new Map(manifest.shortcuts.map((m) => [m.path.toLowerCase(), m]));
    const wanted = [DEBUG_FLAG, ...cleanExtraArgs(this.extraFlags?.().args)];
    const changes: { path: string; args: string; backup: boolean }[] = [];
    const plans = new Map<string, string[]>();
    let upgraded = false;
    for (const s of list) {
      const key = s.path.toLowerCase();
      const entry = entries.get(key);
      if (onlyManaged && !entry) continue;
      const flags = onlyManaged && !argTokens(s.arguments).includes(DEBUG_FLAG) ? wanted.filter((f) => f !== DEBUG_FLAG) : wanted;
      const plan = planShortcut(s.arguments, entry, flags);
      if (plan.args !== s.arguments.trim()) {
        changes.push({ path: s.path, args: plan.args, backup: !entry });
        plans.set(key, plan.added);
      } else if (entry && !sameList(entry.added, plan.added)) {
        // Unchanged, but the manifest now says exactly what ZeroG added (one from 0.6.2 or earlier).
        if (plan.added.length) entries.set(key, { ...entry, added: plan.added });
        else entries.delete(key);
        upgraded = true;
      }
    }
    const declined = onlyManaged ? manifest.declined : false;
    if (!changes.length) {
      if (upgraded || declined !== manifest.declined) await this.writeManifest([...entries.values()], declined);
      return [];
    }
    await mkdir(this.stateDir, { recursive: true });
    // The restore script exists before anything is changed, so an uninstall can always undo.
    await writeFileAtomic(this.restoreScript, `\ufeff${SHORTCUT_RESTORE_SCRIPT}`);
    // All-users shortcuts need administrator rights; they are reported, not forced.
    const results = parseJsonArray<ShortcutResult & { original?: string; backup?: string | null }>(
      await runPowerShell(SET_ARGS_SCRIPT, { changes, backupDir: join(this.stateDir, 'shortcut-backups') }),
    );
    const at = new Date().toISOString();
    for (const r of results) {
      if (!r.ok || !r.changed) continue;
      const key = r.path.toLowerCase();
      const added = plans.get(key) ?? [];
      const prev = entries.get(key);
      // A shortcut that keeps nothing of ZeroG's is no longer ZeroG's to restore.
      if (!added.length) entries.delete(key);
      else entries.set(key, prev ? { ...prev, added, at } : { path: r.path, original: r.original ?? '', backup: r.backup ?? null, at, added });
    }
    await this.writeManifest([...entries.values()], declined);
    this.cache = undefined;
    return results.map(({ path, ok, changed, error, note }) => ({ path, ok, changed, ...(error ? { error } : {}), ...(note ? { note } : {}) }));
  }

  /** Takes off exactly the flags ZeroG added; shortcuts ZeroG did not change are left alone. */
  async restore(): Promise<ShortcutResult[]> {
    if (!this.supported) throw new Error('shortcuts can only be changed on Windows');
    return this.serial(() => this.restoreNow());
  }

  private async restoreNow(): Promise<ShortcutResult[]> {
    if (!(await this.managed()).length) {
      await mkdir(this.stateDir, { recursive: true });
      await this.writeManifest([], true);
      return [];
    }
    await writeFileAtomic(this.restoreScript, `\ufeff${SHORTCUT_RESTORE_SCRIPT}`);
    const out = await new Promise<string>((resolve, reject) => {
      const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.restoreScript, '-Manifest', this.manifest], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let text = '';
      let err = '';
      child.stdout.on('data', (d: Buffer) => (text += d.toString('utf8')));
      child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve(text) : reject(new Error(err.trim().split('\n')[0] || `exit ${code}`))));
    });
    const results = parseJsonArray<ShortcutResult>(out);
    // Entries that were restored (or no longer need it) leave the manifest; failures stay for a retry.
    const failed = new Set(results.filter((r) => !r.ok).map((r) => r.path.toLowerCase()));
    const keep = (await this.managed()).filter((m) => failed.has(m.path.toLowerCase()));
    await this.writeManifest(keep, true);
    this.cache = undefined;
    return results;
  }
}

// ── macOS ─────────────────────────────────────────────────────────────

/** Runs a program (never through a shell) and returns what it printed. */
export type CommandRunner = (file: string, args: string[]) => Promise<string>;

const runCommand: CommandRunner = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error((String(stderr).trim() || error.message).split('\n')[0]!.slice(0, 300)));
      else resolve(String(stdout));
    });
  });

/** The app bundle a path belongs to: the outermost `.app`, not a helper app inside it. */
export function macAppBundle(path: string): string | null {
  const m = /^(.*?\/[^/]+\.app)(?:\/|$)/.exec(path);
  return m ? m[1]! : null;
}

/** Antigravity.app: the bundle this sidecar runs from, else the usual Applications folders. */
export async function findAntigravityApp(env: NodeJS.ProcessEnv = process.env, home = homedir(), exists: (p: string) => boolean = existsSync, execPath = process.execPath): Promise<string | null> {
  if (env.ZEROG_ANTIGRAVITY_APP) return env.ZEROG_ANTIGRAVITY_APP;
  const own = macAppBundle(execPath);
  if (own && /antigravity/i.test(basename(own))) return own;
  for (const p of ['/Applications/Antigravity.app', join(home, 'Applications', 'Antigravity.app')]) if (exists(p)) return p;
  return null;
}

/** A value from an app's Info.plist (plutil ships with macOS). */
export async function plistValue(app: string, key: string, run: CommandRunner = runCommand): Promise<string> {
  return (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', join(app, 'Contents', 'Info.plist')])).trim();
}

/**
 * Quits Antigravity the way the user would (save prompts still appear: it waits up to two
 * minutes), then opens it again with the flag. Arguments: log file, app path, bundle id (may be
 * empty), app name, flag. Only the main binary counts as running, so a helper that lingers a
 * moment after quitting does not block the restart.
 */
export const MAC_RELAUNCH_SCRIPT = `#!/bin/sh
# Written by ZeroG-AGY-Toolkit: restarts Antigravity once in enhanced mode.
LOG="$1"
APP="$2"
APP_ID="$3"
APP_NAME="$4"
shift 4
log() { printf '%s %s\\n' "$(/bin/date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >> "$LOG"; }
running() { /bin/ps -axo comm= | /usr/bin/grep -Fq "$APP/Contents/MacOS/"; }
log start
/bin/sleep 1
if [ -n "$APP_ID" ]; then
  ( /usr/bin/osascript -e 'on run argv' -e 'tell application id (item 1 of argv) to quit' -e 'end run' "$APP_ID" >/dev/null 2>&1 & )
else
  ( /usr/bin/osascript -e 'on run argv' -e 'tell application (item 1 of argv) to quit' -e 'end run' "$APP_NAME" >/dev/null 2>&1 & )
fi
log "asked Antigravity to quit"
i=0
while running && [ "$i" -lt 240 ]; do /bin/sleep 0.5; i=$((i + 1)); done
if running; then log "aborted: Antigravity is still running (a save or quit prompt may be open)"; exit 2; fi
if /usr/bin/open -a "$APP" --args "$@"; then log launched; else log "aborted: open could not start Antigravity"; exit 3; fi
`;

/** The environment for a helper that outlives Antigravity: nothing of Antigravity's or ZeroG's own. */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_)/i.test(k)) out[k] = v;
  return out;
}

export async function relaunchMac(app: string, stateDir: string, opts: { run?: CommandRunner; spawnFn?: typeof spawn } & RelaunchOptions = {}): Promise<void> {
  const run = opts.run ?? runCommand;
  if (/[\r\n]/.test(app)) throw new Error('the app path contains a line break');
  await mkdir(stateDir, { recursive: true });
  const script = join(stateDir, 'relaunch.sh');
  await writeFileAtomic(script, MAC_RELAUNCH_SCRIPT);
  const id = await plistValue(app, 'CFBundleIdentifier', run).catch(() => '');
  const name = basename(app).replace(/\.app$/i, '');
  const flags = [DEBUG_FLAG, ...cleanExtraArgs(opts.extraArgs)];
  const env = { ...cleanEnv(process.env), ...(opts.extraEnv ?? {}) };
  // Its own session (detached), so it is not stopped along with Antigravity's processes.
  const child = (opts.spawnFn ?? spawn)('/bin/sh', [script, join(stateDir, 'relaunch.log'), app, id, name, ...flags], { detached: true, stdio: 'ignore', env });
  child.unref();
}

export const MAC_LAUNCHER_NAME = 'Antigravity (ZeroG).app';
/** Marks a launcher as ZeroG's, so ZeroG only ever replaces or removes its own. */
export const MAC_LAUNCHER_MARK = 'zerog-launcher.json';

/** A string as an AppleScript literal. */
export function appleScriptString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The launcher's script: open Antigravity with the flag(s), nothing else. */
export function launcherScript(app: string, extraArgs: readonly string[] = [], forceHttp1 = false): string[] {
  const flags = [DEBUG_FLAG, ...cleanExtraArgs(extraArgs)].join(' ');
  const prefix = forceHttp1 ? 'GODEBUG=http2client=0 ' : '';
  return [
    '-- Written by ZeroG-AGY-Toolkit: opens Antigravity in enhanced mode (with its debugging port).',
    `do shell script "${prefix}/usr/bin/open -a " & quoted form of ${appleScriptString(app)} & " --args ${flags}"`,
  ];
}

/**
 * macOS: an "Antigravity (ZeroG)" app in ~/Applications that opens Antigravity in enhanced mode,
 * so it can be kept in the Dock or found with Spotlight. It is created and removed only when the
 * user asks; Antigravity's own app is only read (its icon), never changed.
 */
export class MacLauncher implements LaunchShortcuts {
  private readonly home: string;
  private readonly run: CommandRunner;
  private readonly findApp: () => Promise<string | null>;
  private readonly extraFlags?: () => ExtraLaunchFlags;

  constructor(opts: { home?: string; run?: CommandRunner; findApp?: () => Promise<string | null>; extraFlags?: () => ExtraLaunchFlags } = {}) {
    this.home = opts.home ?? homedir();
    this.run = opts.run ?? runCommand;
    this.findApp = opts.findApp ?? (() => findAntigravityApp(process.env, this.home));
    this.extraFlags = opts.extraFlags;
  }

  readonly supported = true;

  get path(): string {
    return join(this.home, 'Applications', MAC_LAUNCHER_NAME);
  }

  private async mark(dir = this.path): Promise<{ by: string; app: string; at: string; args?: string[]; forceHttp1?: boolean } | null> {
    try {
      const m = JSON.parse(await readFile(join(dir, 'Contents', 'Resources', MAC_LAUNCHER_MARK), 'utf8')) as { by?: unknown; app?: unknown; at?: unknown; args?: unknown; forceHttp1?: unknown };
      if (m.by !== 'ZeroG-AGY Toolkit' || typeof m.app !== 'string') return null;
      // Launchers from 0.6.2 and earlier do not record their flags.
      const args = Array.isArray(m.args) && m.args.every((a) => typeof a === 'string') ? (m.args as string[]) : undefined;
      return { by: m.by, app: m.app, at: typeof m.at === 'string' ? m.at : '', ...(args ? { args } : {}), ...(typeof m.forceHttp1 === 'boolean' ? { forceHttp1: m.forceHttp1 } : {}) };
    } catch {
      return null;
    }
  }

  /** The flags the launcher should open Antigravity with now. */
  private wanted(): { args: string[]; forceHttp1: boolean } {
    const extra = this.extraFlags?.();
    return { args: [DEBUG_FLAG, ...cleanExtraArgs(extra?.args)], forceHttp1: !!extra?.forceHttp1 };
  }

  async list(): Promise<ShortcutInfo[]> {
    const mark = await this.mark();
    const app = mark?.app ?? (await this.findApp()) ?? '';
    const extra = this.extraFlags?.();
    const argsStr = [DEBUG_FLAG, ...cleanExtraArgs(extra?.args)].join(' ');
    return [{ path: this.path, kind: 'launcher', target: app, arguments: argsStr, enhanced: !!mark }];
  }

  async managed(): Promise<ManifestEntry[]> {
    const mark = await this.mark();
    return mark ? [{ path: this.path, original: '', backup: null, at: mark.at }] : [];
  }

  async declined(): Promise<boolean> {
    return false;
  }

  /** Never made on its own: an app appearing in ~/Applications must be the user's choice. */
  async ensure(): Promise<ShortcutResult[]> {
    return [];
  }

  async apply(): Promise<ShortcutResult[]> {
    const app = await this.findApp();
    if (!app) throw new Error('Antigravity.app was not found in /Applications or ~/Applications');
    if (existsSync(this.path) && !(await this.mark())) throw new Error(`${this.path} already exists and was not made by ZeroG; it was left alone`);
    return this.build(app);
  }

  /** Rebuilds ZeroG's own launcher when its flags are not the current ones; makes none. */
  async refresh(): Promise<ShortcutResult[]> {
    const mark = await this.mark();
    if (!mark) return [];
    const want = this.wanted();
    if (sameList(mark.args, want.args) && (mark.forceHttp1 ?? false) === want.forceHttp1) return [];
    const app = existsSync(mark.app) ? mark.app : await this.findApp();
    if (!app) return [{ path: this.path, ok: false, changed: false, error: 'Antigravity.app was not found in /Applications or ~/Applications' }];
    return this.build(app);
  }

  private async build(app: string): Promise<ShortcutResult[]> {
    const target = this.path;
    const dir = dirname(target);
    await mkdir(dir, { recursive: true });
    // Built beside the final place, then renamed in: a failure never leaves half a launcher behind.
    const tmp = join(dir, `.zerog-launcher-${process.pid}-${Date.now()}.app`);
    let note: string | undefined;
    try {
      const want = this.wanted();
      const lines = launcherScript(app, want.args, want.forceHttp1);
      await this.run('/usr/bin/osacompile', ['-o', tmp, ...lines.flatMap((l) => ['-e', l])]);
      try {
        const icon = await plistValue(app, 'CFBundleIconFile', this.run);
        const file = /\.icns$/i.test(icon) ? icon : `${icon}.icns`;
        if (!icon || /[/\\]/.test(file)) throw new Error('no icon');
        await copyFile(join(app, 'Contents', 'Resources', file), join(tmp, 'Contents', 'Resources', 'applet.icns'));
      } catch {
        note = 'icon';
      }
      await writeFile(
        join(tmp, 'Contents', 'Resources', MAC_LAUNCHER_MARK),
        JSON.stringify({ by: 'ZeroG-AGY Toolkit', app, flag: DEBUG_FLAG, args: want.args, forceHttp1: want.forceHttp1, at: new Date().toISOString() }, null, 2),
      );
      if (existsSync(target)) await rm(target, { recursive: true, force: true });
      await rename(tmp, target);
    } catch (error) {
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
      return [{ path: target, ok: false, changed: false, error: (error as Error).message }];
    }
    return [{ path: target, ok: true, changed: true, ...(note ? { note } : {}) }];
  }

  async restore(): Promise<ShortcutResult[]> {
    const target = this.path;
    if (!existsSync(target)) return [];
    if (!(await this.mark())) return [{ path: target, ok: false, changed: false, error: 'not made by ZeroG; left alone' }];
    try {
      await rm(target, { recursive: true, force: true });
      return [{ path: target, ok: true, changed: true }];
    } catch (error) {
      return [{ path: target, ok: false, changed: false, error: (error as Error).message }];
    }
  }
}

// ── Linux ─────────────────────────────────────────────────────────────

export const LINUX_DESKTOP_NAME = 'antigravity-zerog.desktop';
export const LINUX_DESKTOP_MARK = '# Written by ZeroG-AGY-Toolkit';

export const LINUX_RELAUNCH_SCRIPT = `#!/bin/sh
# Written by ZeroG-AGY-Toolkit: restarts Antigravity once in enhanced mode on Linux.
LOG="$1"
EXE="$2"
shift 2
log() { printf '%s %s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >> "$LOG"; }
running() { ps -eo args= | grep -F -- "$EXE" | grep -Fv "relaunch.sh" | grep -Fqv "grep"; }
log start
sleep 1
for pid in $(ps -eo pid=,args= | awk -v exe="$EXE" 'index($0, exe) && !index($0, "relaunch.sh") { print $1 }'); do
  kill -TERM "$pid" 2>/dev/null || true
done
log "asked Antigravity to quit"
i=0
while running && [ "$i" -lt 120 ]; do sleep 0.5; i=$((i + 1)); done
if running; then log "aborted: Antigravity is still running"; exit 2; fi
nohup "$EXE" "$@" >/dev/null 2>&1 &
log launched
`;

export async function relaunchLinux(exe: string, stateDir: string, opts: { spawnFn?: typeof spawn } & RelaunchOptions = {}): Promise<void> {
  if (/[\r\n]/.test(exe)) throw new Error('the executable path contains a line break');
  await mkdir(stateDir, { recursive: true });
  const script = join(stateDir, 'relaunch.sh');
  await writeFileAtomic(script, LINUX_RELAUNCH_SCRIPT);
  const flags = [DEBUG_FLAG, ...cleanExtraArgs(opts.extraArgs)];
  const env = { ...cleanEnv(process.env), ...(opts.extraEnv ?? {}) };
  const child = (opts.spawnFn ?? spawn)('/bin/sh', [script, join(stateDir, 'relaunch.log'), exe, ...flags], { detached: true, stdio: 'ignore', env });
  child.unref();
}

/** Builds a Freedesktop .desktop file that starts Antigravity with enhanced mode and proxy flags. */
export function linuxDesktopEntry(exe: string, extraArgs: readonly string[] = [], forceHttp1 = false): string {
  const escaped = exe.replace(/(["\\$`])/g, '\\$1');
  const flags = [DEBUG_FLAG, ...cleanExtraArgs(extraArgs)].join(' ');
  const execLine = forceHttp1 ? `env GODEBUG=http2client=0 "${escaped}" ${flags} %U` : `"${escaped}" ${flags} %U`;
  return [
    LINUX_DESKTOP_MARK,
    '[Desktop Entry]',
    'Type=Application',
    'Name=Antigravity (ZeroG)',
    'Comment=Start Antigravity in ZeroG enhanced mode',
    `Exec=${execLine}`,
    'Icon=antigravity',
    'Terminal=false',
    'Categories=Development;IDE;',
    'StartupNotify=true',
    '',
  ].join('\n');
}

/** The executable a launcher written by linuxDesktopEntry starts. */
export function linuxDesktopExe(text: string): string | null {
  const m = /^Exec=(?:env GODEBUG=http2client=0 )?"((?:[^"\\]|\\.)*)"/m.exec(text);
  return m ? m[1]!.replace(/\\(["\\$`])/g, '$1') : null;
}

/**
 * Linux: an "Antigravity (ZeroG)" .desktop entry under ~/.local/share/applications
 * so users can launch Antigravity in enhanced mode (and with global proxy / HTTP/1.1)
 * in one click from their application menu.
 */
export class LinuxLauncher implements LaunchShortcuts {
  private readonly dir: string;
  private readonly findExe: () => Promise<string | null>;
  private readonly extraFlags?: () => ExtraLaunchFlags;

  constructor(opts: { env?: NodeJS.ProcessEnv; home?: string; findExe?: () => Promise<string | null>; extraFlags?: () => ExtraLaunchFlags } = {}) {
    const env = opts.env ?? process.env;
    const home = opts.home ?? homedir();
    const dataHome = env.XDG_DATA_HOME || join(home, '.local', 'share');
    this.dir = join(dataHome, 'applications');
    this.findExe = opts.findExe ?? (() => findAntigravityExe(env, 'linux'));
    this.extraFlags = opts.extraFlags;
  }

  readonly supported = true;

  get path(): string {
    return join(this.dir, LINUX_DESKTOP_NAME);
  }

  private async isOwn(): Promise<boolean> {
    try {
      const text = await readFile(this.path, 'utf8');
      return text.includes(LINUX_DESKTOP_MARK);
    } catch {
      return false;
    }
  }

  async list(): Promise<ShortcutInfo[]> {
    const own = await this.isOwn();
    const exe = (await this.findExe()) ?? '';
    const extra = this.extraFlags?.();
    const argsStr = [DEBUG_FLAG, ...cleanExtraArgs(extra?.args)].join(' ');
    return [{ path: this.path, kind: 'launcher', target: exe, arguments: argsStr, enhanced: own }];
  }

  async managed(): Promise<ManifestEntry[]> {
    return (await this.isOwn()) ? [{ path: this.path, original: '', backup: null, at: '' }] : [];
  }

  async declined(): Promise<boolean> {
    return false;
  }

  async ensure(): Promise<ShortcutResult[]> {
    return [];
  }

  async apply(): Promise<ShortcutResult[]> {
    const exe = await this.findExe();
    if (!exe) throw new Error('Antigravity executable was not found');
    if (existsSync(this.path) && !(await this.isOwn())) throw new Error(`${this.path} already exists and was not made by ZeroG; it was left alone`);
    const extra = this.extraFlags?.();
    await mkdir(this.dir, { recursive: true });
    await writeFileAtomic(this.path, linuxDesktopEntry(exe, extra?.args, !!extra?.forceHttp1));
    return [{ path: this.path, ok: true, changed: true }];
  }

  /** Rewrites ZeroG's own launcher when its flags are not the current ones; makes none. */
  async refresh(): Promise<ShortcutResult[]> {
    const text = await readFile(this.path, 'utf8').catch(() => '');
    if (!text.includes(LINUX_DESKTOP_MARK)) return [];
    // The program the launcher starts stays the one it was made for.
    const exe = linuxDesktopExe(text) ?? (await this.findExe());
    if (!exe) return [{ path: this.path, ok: false, changed: false, error: 'Antigravity executable was not found' }];
    const extra = this.extraFlags?.();
    const next = linuxDesktopEntry(exe, extra?.args, !!extra?.forceHttp1);
    if (next === text) return [];
    await writeFileAtomic(this.path, next);
    return [{ path: this.path, ok: true, changed: true }];
  }

  async restore(): Promise<ShortcutResult[]> {
    if (!existsSync(this.path)) return [];
    if (!(await this.isOwn())) return [{ path: this.path, ok: false, changed: false, error: 'not made by ZeroG; left alone' }];
    await rm(this.path, { force: true });
    return [{ path: this.path, ok: true, changed: true }];
  }
}
