import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { runPowerShell } from '../native/launch.js';
import { createPosixVault, type SaveResult, type VaultListing } from './vault-posix.js';

/**
 * One-click account switching keeps each account's Antigravity sign-in in the
 * Windows Credential Manager, next to Antigravity's own entry:
 *
 *   gemini:antigravity            Antigravity's sign-in (its language server reads it at start)
 *   zerog-agy:acct:<id>           a saved copy per account, with Antigravity's user scope id
 *   zerog-agy:backup              the sign-in as it was before the last switch
 *
 * All reading and writing happens inside a PowerShell process. ZeroG itself only
 * ever sees account ids (the same 12-character hash the account book uses) and
 * results, never a token or an address. The copies are made only when the user
 * asks for it (save, switch, add an account), and every switch is confirmed first.
 */

export interface VaultTargets {
  /** Antigravity's own credential. */
  active: string;
  /** ZeroG's saved copies: prefix + account id. */
  prefix: string;
  backup: string;
  /** Antigravity's per-user scope id file (%APPDATA%\Antigravity\credential-user-scope). */
  scopeFile: string;
}

export function defaultVaultTargets(env: NodeJS.ProcessEnv = process.env): VaultTargets {
  return {
    active: 'gemini:antigravity',
    prefix: 'zerog-agy:acct:',
    backup: 'zerog-agy:backup',
    scopeFile: join(env.APPDATA || join(env.USERPROFILE || '', 'AppData', 'Roaming'), 'Antigravity', 'credential-user-scope'),
  };
}

export const ACCOUNT_ID = /^[0-9a-f]{12}$/;

/**
 * PowerShell library: Credential Manager access (CredRead/CredWrite/CredDelete/
 * CredEnumerate) and the packing of a sign-in with its scope id. Callers set
 * $Active, $Prefix, $Backup and $ScopeFile first.
 */
export const VAULT_LIB = String.raw`
if (-not ('ZgVault' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class ZgVault {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public long LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob;
    public int Persist; public int AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL cred, int flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredDeleteW(string target, int type, int flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredEnumerateW(string filter, int flags, out int count, out IntPtr creds);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  const int GENERIC = 1;
  const int NOT_FOUND = 1168;
  public class Entry { public string User; public byte[] Blob; public int Persist; public DateTime Written; }
  public static Entry Read(string target) {
    IntPtr p;
    if (!CredReadW(target, GENERIC, 0, out p)) { int e = Marshal.GetLastWin32Error(); if (e == NOT_FOUND) return null; throw new Win32Exception(e); }
    try {
      var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      var b = new byte[c.CredentialBlobSize];
      if (b.Length > 0) Marshal.Copy(c.CredentialBlob, b, 0, b.Length);
      return new Entry { User = c.UserName, Blob = b, Persist = c.Persist, Written = DateTime.FromFileTimeUtc(c.LastWritten) };
    } finally { CredFree(p); }
  }
  public static void Write(string target, string user, byte[] blob, int persist, string comment) {
    var c = new CREDENTIAL { Type = GENERIC, TargetName = target, UserName = user, Persist = persist, Comment = comment, CredentialBlobSize = blob.Length };
    c.CredentialBlob = Marshal.AllocHGlobal(Math.Max(1, blob.Length));
    try {
      Marshal.Copy(blob, 0, c.CredentialBlob, blob.Length);
      if (!CredWriteW(ref c, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
    } finally {
      for (int i = 0; i < blob.Length; i++) Marshal.WriteByte(c.CredentialBlob, i, 0);
      Marshal.FreeHGlobal(c.CredentialBlob);
    }
  }
  public static bool Delete(string target) {
    if (CredDeleteW(target, GENERIC, 0)) return true;
    int e = Marshal.GetLastWin32Error(); if (e == NOT_FOUND) return false; throw new Win32Exception(e);
  }
  public static string[] List(string filter) {
    int n; IntPtr p;
    if (!CredEnumerateW(filter, 0, out n, out p)) { int e = Marshal.GetLastWin32Error(); if (e == NOT_FOUND) return new string[0]; throw new Win32Exception(e); }
    try {
      var r = new List<string>();
      for (int i = 0; i < n; i++) {
        var c = (CREDENTIAL)Marshal.PtrToStructure(Marshal.ReadIntPtr(p, i * IntPtr.Size), typeof(CREDENTIAL));
        if (c.Type == GENERIC) r.Add(c.TargetName);
      }
      return r.ToArray();
    } finally { CredFree(p); }
  }
}
'@
}
# The account a sign-in belongs to, as the account book names it: sha256 of the address, 12 hex characters.
function Get-ZgIdOf([byte[]]$Blob) {
  try { $j = [Text.Encoding]::UTF8.GetString($Blob) | ConvertFrom-Json } catch { return $null }
  $email = [string]$j.id_token_email
  if (-not $email) { return $null }
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($email.Trim().ToLowerInvariant()))
  return (-join ($h | ForEach-Object { $_.ToString('x2') })).Substring(0, 12)
}
function Get-ZgScope { if ($ScopeFile -and (Test-Path -LiteralPath $ScopeFile)) { return [IO.File]::ReadAllText($ScopeFile) } return '' }
function Set-ZgScope([string]$Value) {
  if (-not $ScopeFile) { return }
  if (-not $Value) { if (Test-Path -LiteralPath $ScopeFile) { Remove-Item -LiteralPath $ScopeFile -Force }; return }
  $tmp = $ScopeFile + '.zerog-tmp'
  [IO.File]::WriteAllText($tmp, $Value, (New-Object Text.UTF8Encoding $false))
  if (Test-Path -LiteralPath $ScopeFile) { [IO.File]::Replace($tmp, $ScopeFile, [NullString]::Value) } else { [IO.File]::Move($tmp, $ScopeFile) }
}
# Saves a sign-in (or "nobody signed in" when $Entry is null) with its scope id under $Target.
function Write-ZgPacked([string]$Target, $Entry, [string]$Scope) {
  $o = [ordered]@{ v = 1; id = ''; user = ''; persist = 2; scope = $Scope; cred = '' }
  if ($Entry) {
    $id = Get-ZgIdOf $Entry.Blob
    if (-not $id) { throw 'unrecognized' }
    $o.id = $id; $o.user = [string]$Entry.User; $o.persist = [int]$Entry.Persist; $o.cred = [Convert]::ToBase64String($Entry.Blob)
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($o | ConvertTo-Json -Compress))
  if ($bytes.Length -gt 2560) { throw 'too-large' }
  [ZgVault]::Write($Target, 'zerog-agy', $bytes, 2, 'ZeroG-AGY-Toolkit: saved Antigravity sign-in')
  return $o.id
}
function Read-ZgPacked([string]$Target) {
  $e = [ZgVault]::Read($Target)
  if (-not $e) { return $null }
  $o = [Text.Encoding]::UTF8.GetString($e.Blob) | ConvertFrom-Json
  if ($o.v -ne 1) { throw 'corrupt' }
  $blob = $null
  if ($o.cred) { $blob = [Convert]::FromBase64String([string]$o.cred) }
  if ($blob -and ((Get-ZgIdOf $blob) -ne [string]$o.id)) { throw 'corrupt' }
  return @{ id = [string]$o.id; user = [string]$o.user; persist = [int]$o.persist; scope = [string]$o.scope; blob = $blob }
}
# Puts a packed sign-in in Antigravity's place, or signs Antigravity out locally when it holds none.
function Use-ZgPacked($P) {
  if ($P.blob) { [ZgVault]::Write($Active, $P.user, [byte[]]$P.blob, $P.persist, $null) } else { [void][ZgVault]::Delete($Active) }
  Set-ZgScope $P.scope
  Sync-ZgFiles $P.blob
}
# Antigravity's fallback file (read when the Credential Manager does not answer) must not hold another
# account; the official CLI, once set up, keeps its own copy: both follow the window's sign-in.
function Sync-ZgFiles($Blob) {
  $gemini = Join-Path $env:USERPROFILE '.gemini'
  $fallback = Join-Path $gemini 'jetski-standalone-oauth-token'
  if ($Blob) {
    if (Test-Path -LiteralPath $fallback) { [IO.File]::WriteAllBytes($fallback, [byte[]]$Blob) }
    $cli = Join-Path $gemini 'antigravity-cli'
    if (Test-Path -LiteralPath $cli -PathType Container) { [IO.File]::WriteAllBytes((Join-Path $cli 'antigravity-oauth-token'), [byte[]]$Blob) }
  } elseif (Test-Path -LiteralPath $fallback) { Remove-Item -LiteralPath $fallback -Force }
}
`;

const OPS_SCRIPT = String.raw`$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$Active = [string]$in.active; $Prefix = [string]$in.prefix; $Backup = [string]$in.backup; $ScopeFile = [string]$in.scopeFile
${VAULT_LIB}
$out = $null
switch ([string]$in.op) {
  'active' {
    $e = [ZgVault]::Read($Active)
    $out = @{ present = [bool]$e; id = $null }
    if ($e) { $out.id = Get-ZgIdOf $e.Blob }
  }
  'save' {
    $id = [string]$in.id
    $e = [ZgVault]::Read($Active)
    if (-not $e) { $out = @{ result = 'no-active' } }
    else {
      $cur = Get-ZgIdOf $e.Blob
      if (-not $cur) { $out = @{ result = 'unrecognized' } }
      elseif ($cur -ne $id) { $out = @{ result = 'mismatch' } }
      else {
        try { [void](Write-ZgPacked ($Prefix + $id) $e (Get-ZgScope)); $out = @{ result = 'saved' } }
        catch { if ($_.Exception.Message -eq 'too-large') { $out = @{ result = 'too-large' } } else { throw } }
      }
    }
  }
  'forget' { $out = @{ ok = [ZgVault]::Delete($Prefix + [string]$in.id) } }
  'export' {
    # The sign-in of one account, written to a file only this user can read (a quota check, an SSH payload).
    $id = [string]$in.id
    $blob = $null
    if (-not $in.savedOnly) {
      $e = [ZgVault]::Read($Active)
      if ($e -and (Get-ZgIdOf $e.Blob) -eq $id) { $blob = $e.Blob }
    }
    if (-not $blob) { $p = Read-ZgPacked ($Prefix + $id); if ($p -and $p.id -eq $id -and $p.blob) { $blob = [byte[]]$p.blob } }
    if (-not $blob) { $out = @{ ok = $false } }
    else {
      $file = [string]$in.file
      [void](New-Item -ItemType Directory -Force -Path (Split-Path -Parent $file))
      [IO.File]::WriteAllBytes($file, $blob)
      $out = @{ ok = $true }
    }
  }
  'import' {
    # Antigravity renewed the tokens: keep them, only if the file still holds that account.
    $id = [string]$in.id; $file = [string]$in.file
    $out = @{ ok = $false }
    if (Test-Path -LiteralPath $file) {
      $blob = [IO.File]::ReadAllBytes($file)
      $p = Read-ZgPacked ($Prefix + $id)
      if ($p -and $p.blob -and (Get-ZgIdOf $blob) -eq $id -and [Convert]::ToBase64String([byte[]]$p.blob) -ne [Convert]::ToBase64String($blob)) {
        try { [void](Write-ZgPacked ($Prefix + $id) ([pscustomobject]@{ User = $p.user; Blob = $blob; Persist = $p.persist }) $p.scope); $out = @{ ok = $true } } catch { $out = @{ ok = $false } }
      }
    }
  }
  'purge' {
    $n = 0
    foreach ($t in [ZgVault]::List($Prefix + '*')) { if ([ZgVault]::Delete($t)) { $n++ } }
    if ([ZgVault]::Delete($Backup)) { $n++ }
    $out = @{ removed = $n }
  }
  default { throw 'unknown op' }
}
$out | ConvertTo-Json -Compress
`;

/**
 * The switch itself, run detached (through Explorer, like the enhanced-mode
 * relaunch) so it outlives Antigravity and ZeroG's own sidecar:
 * close Antigravity's windows → wait for it and its language server to exit →
 * keep the current sign-in (backup + saved copy) → put the chosen one in place
 * (or clear it, to add an account) → start Antigravity again. Any failure after
 * the backup puts the old sign-in back before Antigravity starts.
 */
export const SWITCH_SCRIPT = String.raw`param([string]$Job, [string]$Log)
$ErrorActionPreference = 'Stop'
$j = [IO.File]::ReadAllText($Job) | ConvertFrom-Json
$jobId = [string]$j.id
function Write-Log([string]$m) { Add-Content -LiteralPath $Log -Value ("{0} {1} {2}" -f (Get-Date).ToString('o'), $jobId, $m) -Encoding UTF8 }
$Active = [string]$j.active; $Prefix = [string]$j.prefix; $Backup = [string]$j.backup; $ScopeFile = [string]$j.scopeFile
try { ${VAULT_LIB} } catch { Write-Log ('aborted: helper ' + $_.Exception.Message); exit 3 }
$exePath = [IO.Path]::GetFullPath([string]$j.exe)
$dir = Split-Path -Parent $exePath
$name = [IO.Path]::GetFileNameWithoutExtension($exePath)
function Get-Running { @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -ieq $exePath) } catch { $false } }) }
function Get-Servers { @(Get-Process -Name 'language_server*' -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and ([IO.Path]::GetFullPath($_.Path)).StartsWith($dir + '\', 'OrdinalIgnoreCase') } catch { $false } }) }
function Start-Antigravity {
  if (-not $j.launch) { Write-Log 'launched (skipped)'; return }
  foreach ($k in @(Get-ChildItem env: | Where-Object { $_.Name -like 'ELECTRON_*' -or $_.Name -like 'ANTIGRAVITY_*' -or $_.Name -like 'ZEROG_*' } | ForEach-Object { $_.Name })) { Remove-Item -LiteralPath "env:$k" -ErrorAction SilentlyContinue }
  $argv = @()
  if ($j.flag) { $argv += '--remote-debugging-port=0' }
  $proxy = [string]$j.proxy
  if ($proxy) {
    # The account's own proxy: Chromium's switch for the window, the environment for its language server.
    $argv += ('--proxy-server=' + $proxy)
    foreach ($k in 'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY') { Set-Item -LiteralPath "env:$k" -Value $proxy }
  }
  if ($argv.Count) { Start-Process -FilePath $exePath -ArgumentList $argv -WorkingDirectory $dir } else { Start-Process -FilePath $exePath -WorkingDirectory $dir }
  Write-Log 'launched'
}
Write-Log ('start ' + [string]$j.mode)
Start-Sleep -Milliseconds 800
$windows = @(Get-Running | Where-Object { $_.MainWindowHandle -ne 0 })
foreach ($p in $windows) { [void]$p.CloseMainWindow() }
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Running).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
if ((Get-Running).Count -gt 0) { Write-Log 'aborted: still-running'; exit 2 }
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Servers).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
if ((Get-Servers).Count -gt 0) { Write-Log 'aborted: server-running'; Start-Antigravity; exit 2 }
Write-Log 'closed'
$backedUp = $false
try {
  if ([string]$j.mode -eq 'restore') {
    $b = Read-ZgPacked $Backup
    if (-not $b) { throw 'no-backup' }
    Use-ZgPacked $b
    Write-Log ('restored ' + $b.id)
  } else {
    # The way back first: the current sign-in as it is now (latest tokens), as the backup and under its account.
    $cur = [ZgVault]::Read($Active)
    $curId = [string](Write-ZgPacked $Backup $cur (Get-ZgScope))
    $backedUp = $true
    if ($curId) { [void](Write-ZgPacked ($Prefix + $curId) $cur (Get-ZgScope)); Write-Log ('saved ' + $curId) }
    if ([string]$j.mode -eq 'switch') {
      $p = Read-ZgPacked ($Prefix + [string]$j.to)
      if (-not $p -or -not $p.blob) { throw 'missing' }
      if ($p.id -ne [string]$j.to) { throw 'wrong-account' }
      Use-ZgPacked $p
      $now = [ZgVault]::Read($Active)
      if (-not $now -or (Get-ZgIdOf $now.Blob) -ne [string]$j.to) { throw 'not-written' }
      Write-Log ('swapped ' + $p.id)
    } else {
      [void][ZgVault]::Delete($Active)
      Set-ZgScope ''
      Sync-ZgFiles $null
      Write-Log 'cleared'
    }
  }
} catch {
  $ex = $_.Exception
  while ($ex.InnerException) { $ex = $ex.InnerException }
  if ($ex -is [ComponentModel.Win32Exception]) { $why = 'win32-' + $ex.NativeErrorCode } else { $why = [string]$ex.Message }
  if ($why -notmatch '^[a-z0-9-]{2,24}$') { $why = 'error' }
  Write-Log ('failed: ' + $why)
  if ($backedUp) {
    try { Use-ZgPacked (Read-ZgPacked $Backup); Write-Log 'rolled-back' } catch { Write-Log 'rollback-failed' }
  }
}
Start-Antigravity
`;

export type { SaveResult, VaultListing } from './vault-posix.js';

/** Saved sign-ins for one-click switching: the Windows Credential Manager, or the macOS / Linux keyring (vault-posix.ts). */
export interface AccountVault {
  readonly supported: boolean;
  /** Where the sign-ins are kept. */
  readonly kind: 'credential-manager' | 'keychain' | 'secret-service' | 'file';
  list(maxAgeMs?: number): Promise<VaultListing>;
  invalidate(): void;
  /** The account Antigravity's sign-in belongs to: null when it is not recognisable, undefined when there is none. */
  activeId(): Promise<string | null | undefined>;
  /** Copies Antigravity's current sign-in for `id`; refused when it belongs to another account. */
  save(id: string): Promise<SaveResult>;
  forget(id: string): Promise<boolean>;
  /** Removes every sign-in ZeroG saved (uninstall); Antigravity's own entry is never touched. */
  purge(): Promise<number>;
  /** Writes the saved sign-in of `id` to `file` (only this user can read it): a quota check, an SSH payload. */
  exportTo(id: string, file: string, savedOnly?: boolean): Promise<boolean>;
  /** Antigravity renewed the tokens of `id` in `file`: keep them, if the file still holds that account. */
  importRenewed(id: string, file: string): Promise<boolean>;
}

type Runner = (script: string, input: unknown, timeoutMs?: number) => Promise<string>;
type Lister = () => Promise<string>;

const listCredentials: Lister = () =>
  new Promise((resolve, reject) => {
    execFile('cmdkey.exe', ['/list'], { windowsHide: true, timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
  });

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class WindowsVault implements AccountVault {
  readonly supported: boolean;
  readonly kind = 'credential-manager' as const;
  private cache: { at: number; value: VaultListing } | null = null;

  constructor(
    readonly targets: VaultTargets = defaultVaultTargets(),
    private readonly run: Runner = runPowerShell,
    private readonly lister: Lister = listCredentials,
    platform: NodeJS.Platform = process.platform,
  ) {
    this.supported = platform === 'win32';
  }

  private async op<T>(op: string, extra: Record<string, unknown> = {}): Promise<T> {
    if (!this.supported) throw new Error('saved sign-ins need the Windows Credential Manager');
    const out = await this.run(OPS_SCRIPT, { op, ...this.targets, ...extra }, 30_000);
    const line = out.split(/\r?\n/).filter(Boolean).pop() ?? 'null';
    return JSON.parse(line) as T;
  }

  /** Which accounts have a saved sign-in. Names only: no secret is read for this. */
  async list(maxAgeMs = 15_000): Promise<VaultListing> {
    if (!this.supported) return { saved: [], backup: false };
    if (this.cache && Date.now() - this.cache.at < maxAgeMs) return this.cache.value;
    const text = await this.lister();
    const re = new RegExp(`${escapeRe(this.targets.prefix)}([0-9a-f]{12})(?![0-9a-z])`, 'g');
    const saved = [...new Set([...text.matchAll(re)].map((m) => m[1]!))].sort();
    const backup = new RegExp(`${escapeRe(this.targets.backup)}(?![0-9a-z:-])`).test(text);
    const value = { saved, backup };
    this.cache = { at: Date.now(), value };
    return value;
  }

  invalidate(): void {
    this.cache = null;
  }

  async activeId(): Promise<string | null | undefined> {
    const r = await this.op<{ present: boolean; id: string | null }>('active');
    return r.present ? r.id : undefined;
  }

  async exportTo(id: string, file: string, savedOnly = false): Promise<boolean> {
    if (!ACCOUNT_ID.test(id)) throw new Error('bad account id');
    return (await this.op<{ ok: boolean }>('export', { id, file, savedOnly })).ok;
  }

  async importRenewed(id: string, file: string): Promise<boolean> {
    if (!ACCOUNT_ID.test(id)) throw new Error('bad account id');
    const ok = (await this.op<{ ok: boolean }>('import', { id, file })).ok;
    this.invalidate();
    return ok;
  }

  async save(id: string): Promise<SaveResult> {
    if (!ACCOUNT_ID.test(id)) throw new Error('bad account id');
    const r = await this.op<{ result: SaveResult }>('save', { id });
    this.invalidate();
    return r.result;
  }

  async forget(id: string): Promise<boolean> {
    if (!ACCOUNT_ID.test(id)) throw new Error('bad account id');
    const r = await this.op<{ ok: boolean }>('forget', { id });
    this.invalidate();
    return r.ok;
  }

  async purge(): Promise<number> {
    const r = await this.op<{ removed: number }>('purge');
    this.invalidate();
    return r.removed;
  }
}

// ── The switch journal ──────────────────────────────────────────────────

export interface SwitchLog {
  started: boolean;
  closed: boolean;
  aborted?: string;
  failed?: string;
  rolledBack: boolean;
  rollbackFailed: boolean;
  saved?: string;
  swapped?: string;
  restored?: string;
  cleared: boolean;
  launchedAt?: string;
}

/** What the detached script wrote for one job (lines are "<time> <job id> <message>"). */
export function parseSwitchLog(text: string, jobId: string): SwitchLog {
  const out: SwitchLog = { started: false, closed: false, rolledBack: false, rollbackFailed: false, cleared: false };
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    const a = line.indexOf(' ');
    const b = line.indexOf(' ', a + 1);
    if (a < 0 || b < 0 || line.slice(a + 1, b) !== jobId) continue;
    const at = line.slice(0, a);
    const msg = line.slice(b + 1);
    const word = (prefix: string) => (msg.startsWith(prefix) ? msg.slice(prefix.length).trim() : undefined);
    if (msg.startsWith('start')) out.started = true;
    else if (msg === 'closed') out.closed = true;
    else if (word('aborted:') !== undefined) out.aborted = word('aborted:');
    else if (word('failed:') !== undefined) out.failed = word('failed:');
    else if (msg === 'rolled-back') out.rolledBack = true;
    else if (msg === 'rollback-failed') out.rollbackFailed = true;
    else if (word('saved ') !== undefined) out.saved = word('saved ');
    else if (word('swapped ') !== undefined) out.swapped = word('swapped ');
    else if (word('restored ') !== undefined) out.restored = word('restored ');
    else if (msg === 'cleared') out.cleared = true;
    else if (msg.startsWith('launched')) out.launchedAt = at;
  }
  return out;
}

/** The vault for this system; unsupported elsewhere. */
export async function createAccountVault(platform: NodeJS.Platform = process.platform): Promise<AccountVault> {
  if (platform === 'win32') return new WindowsVault();
  if (platform === 'darwin' || platform === 'linux') return createPosixVault(platform);
  return new WindowsVault(defaultVaultTargets(), runPowerShell, listCredentials, platform);
}
