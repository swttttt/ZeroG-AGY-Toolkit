import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Writes in flight per file: a second write to the same file waits for the first. */
const chains = new Map<string, Promise<void>>();

/**
 * Write-then-rename so a crash never leaves a half-written file. The file is
 * created owner-only (0600 on POSIX; Windows keeps the user-profile ACL).
 * Writes to one file are serialised, and on Windows the rename is retried for
 * a moment while another program (a virus scanner, a reader) holds the file.
 */
export function writeFileAtomic(path: string, data: string): Promise<void> {
  const next = (chains.get(path) ?? Promise.resolve()).catch(() => {}).then(() => writeOnce(path, data));
  chains.set(path, next);
  void next
    .finally(() => {
      if (chains.get(path) === next) chains.delete(path);
    })
    .catch(() => {});
  return next;
}

async function writeOnce(path: string, data: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    const handle = await open(tmp, 'w', 0o600);
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWhenFree(tmp, path);
  } catch (error) {
    // Whatever failed (a full disk, the rename), the temporary file goes: a store that retries
    // every few seconds would otherwise leave one behind each time.
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

/** The temporary name writeOnce gives: `<file>.<pid>.<8 hex digits>.tmp`. */
const TEMP_NAME = /^.+\.\d+\.[0-9a-f]{8}\.tmp$/;

/**
 * Removes the temporary files interrupted writes left in `dirs` (not in their subfolders): a crash
 * or a power cut between writing and renaming. Only names of the exact shape writeOnce uses, and
 * only when older than `minAgeMs`, so a write under way in another ZeroG process is never touched.
 * Returns the files removed; never throws.
 */
export async function sweepTempFiles(dirs: readonly string[], minAgeMs = 10 * 60_000, now = Date.now()): Promise<string[]> {
  const removed: string[] = [];
  for (const dir of new Set(dirs)) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !TEMP_NAME.test(entry.name)) continue;
      const file = join(dir, entry.name);
      try {
        if (now - (await stat(file)).mtimeMs < minAgeMs) continue;
        await rm(file, { force: true });
        removed.push(file);
      } catch {
        // Gone already, or held by another program: the next start tries again.
      }
    }
  }
  return removed;
}

/** About two seconds of retries in all, then the error is real. */
export async function renameWhenFree(from: string, to: string, tries = 8): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '') || i >= tries) throw error;
      await sleep(25 * 2 ** Math.min(i, 4));
    }
  }
}

export async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    // Corrupt file: keep it aside for inspection instead of silently losing it.
    if (error instanceof SyntaxError) {
      await rename(path, `${path}.corrupt-${Date.now()}`).catch(() => {});
      return undefined;
    }
    throw error;
  }
}
