import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { runPowerShell } from '../native/launch.js';
import { VAULT_LIB } from './account-vault.js';
import { detectStore, type SecretStore, ZG_SERVICE } from './vault-posix.js';

/**
 * The key that seals the secrets in settings.json (AI provider keys, the proxy password),
 * kept in the system's credential store the way browsers keep the key for saved passwords:
 *
 *   Windows  Credential Manager, generic credential "zerog-agy:settings-key:<folder hash>",
 *            this computer only (never roams)
 *   macOS    the login Keychain, service "zerog-agy", account "settings-key-<folder hash>"
 *   Linux    the Secret Service (secret-tool), the same service and account
 *
 * One key per data folder, so a development copy and the installed one never share it.
 * settings.json holds the secrets only encrypted with it (AES-256-GCM); the key never leaves
 * the credential store except into this process. Where there is no credential store (Linux
 * without a Secret Service), there is no key and the secrets stay in settings.json as before.
 */
export interface SecretKeyStore {
  /** Where the key is kept. */
  readonly kind: 'credential-manager' | 'keychain' | 'secret-service';
  /** The key, or null while none was made. Throws when the store does not answer. */
  read(): Promise<Buffer | null>;
  /** The key, made and kept first when there is none yet. */
  obtain(): Promise<Buffer>;
}

export const KEY_BYTES = 32;

/** A short, stable name for a data folder: its absolute path, hashed. */
export function folderTag(dataDir: string, platform: NodeJS.Platform = process.platform): string {
  const abs = resolve(dataDir);
  return createHash('sha256')
    .update(platform === 'win32' ? abs.toLowerCase() : abs)
    .digest('hex')
    .slice(0, 12);
}

function decodeKey(text: string | null | undefined): Buffer | null {
  if (!text) return null;
  const key = Buffer.from(text, 'base64');
  if (key.length !== KEY_BYTES) throw new Error('the settings key in the credential store is damaged');
  return key;
}

/**
 * Runs inside PowerShell like the account vault: reads the key and, for "obtain", makes one
 * when there is none. The key is made there and comes back on standard output only, so it is
 * never in an environment variable or on a command line.
 */
const WINDOWS_KEY_SCRIPT = String.raw`$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$Target = [string]$in.target
${VAULT_LIB}
$e = [ZgVault]::Read($Target)
if (-not $e -and [string]$in.op -eq 'obtain') {
  $b = New-Object byte[] ${KEY_BYTES}
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [ZgVault]::Write($Target, 'zerog-agy', $b, 2, 'ZeroG-AGY-Toolkit: key for the secrets in settings.json')
  $e = [ZgVault]::Read($Target)
}
$key = $null
if ($e) { $key = [Convert]::ToBase64String($e.Blob) }
@{ key = $key } | ConvertTo-Json -Compress
`;

type PsRunner = (script: string, input: unknown, timeoutMs?: number) => Promise<string>;

export class WindowsKeyStore implements SecretKeyStore {
  readonly kind = 'credential-manager' as const;

  constructor(
    readonly target: string,
    private readonly run: PsRunner = runPowerShell,
  ) {}

  private async op(op: 'read' | 'obtain'): Promise<Buffer | null> {
    const out = await this.run(WINDOWS_KEY_SCRIPT, { op, target: this.target }, 15_000);
    const line = out.split(/\r?\n/).filter(Boolean).pop() ?? '{}';
    return decodeKey((JSON.parse(line) as { key?: string | null }).key);
  }

  read(): Promise<Buffer | null> {
    return this.op('read');
  }

  async obtain(): Promise<Buffer> {
    const key = await this.op('obtain');
    if (!key) throw new Error('the credential store did not keep the settings key');
    return key;
  }
}

/** The macOS Keychain or the Secret Service, through the same tools the account vault uses. */
export class PosixKeyStore implements SecretKeyStore {
  constructor(
    private readonly store: SecretStore,
    readonly user: string,
  ) {}

  get kind(): 'keychain' | 'secret-service' {
    return this.store.kind;
  }

  async read(): Promise<Buffer | null> {
    return decodeKey(await this.store.get(ZG_SERVICE, this.user));
  }

  async obtain(): Promise<Buffer> {
    const known = await this.read();
    if (known) return known;
    await this.store.set(ZG_SERVICE, this.user, randomBytes(KEY_BYTES).toString('base64'), 'ZeroG-AGY-Toolkit: key for the secrets in settings.json');
    // Read back: whatever the store kept is the key from now on.
    const kept = await this.read();
    if (!kept) throw new Error('the credential store did not keep the settings key');
    return kept;
  }
}

/** The store for this system, or null where there is none (the secrets then stay in settings.json). */
export async function createSecretKeyStore(dataDir: string, platform: NodeJS.Platform = process.platform): Promise<SecretKeyStore | null> {
  const tag = folderTag(dataDir, platform);
  if (platform === 'win32') return new WindowsKeyStore(`zerog-agy:settings-key:${tag}`);
  const store = await detectStore(platform);
  return store ? new PosixKeyStore(store, `settings-key-${tag}`) : null;
}
