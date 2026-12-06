import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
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
  const handle = await open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(data, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await renameWhenFree(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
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
