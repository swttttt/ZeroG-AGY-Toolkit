import { existsSync } from 'node:fs';
import { lstat, mkdir, open, realpath, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { NativeContext, NativeServiceDeps } from './types.js';

const PASTE_GITIGNORE = '# Written by ZeroG-AGY-Toolkit: pasted text saved for the agent to read. Not for git.\n*\n';

const pad2 = (n: number) => String(n).padStart(2, '0');
/** paste-20261206-193015 in local time, so the files sort by when they were pasted. */
function pasteName(text: string, at = new Date()): string {
  const stamp = `${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}-${pad2(at.getHours())}${pad2(at.getMinutes())}${pad2(at.getSeconds())}`;
  let json = false;
  if (/^\s*[[{]/.test(text)) {
    try {
      JSON.parse(text);
      json = true;
    } catch {
      // Not JSON after all: plain text.
    }
  }
  return `paste-${stamp}${json ? '.json' : '.txt'}`;
}

export function cleanName(name: string): string {
  // Windows forbids these; the rest of the name stays as the export route made it.
  // No separators and no leading dots, so the file always lands inside the chosen folder.
  let n = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+/, '')
    .slice(0, 180);
  // Device names (CON, NUL, COM1 …) are not files on Windows.
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`;
  return n || 'zerog-export';
}

/** "name.ext", then "name (2).ext", "name (3).ext" … */
function numbered(filename: string, n: number): string {
  if (n < 2) return filename;
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  return `${stem} (${n})${ext}`;
}

export function uniquePath(dir: string, filename: string): string {
  let path = join(dir, filename);
  for (let n = 2; existsSync(path) && n < 1000; n++) path = join(dir, numbered(filename, n));
  return path;
}

/** Whether `path` lies below `root` (both real paths). */
function below(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Creates the file `path` with `data`, never over anything already there: an existing file or link,
 * even one that points nowhere, fails it with EEXIST instead of being written through. Exclusive
 * creation alone refuses a link on POSIX systems; looking first refuses one on Windows as well,
 * where creating a file is not promised to stop at a link. A write that fails takes the new file
 * away again.
 */
async function createNew(path: string, data: string | Uint8Array): Promise<void> {
  const taken = await lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
  if (taken) throw Object.assign(new Error('the file exists'), { code: 'EEXIST' });
  const file = await open(path, 'wx');
  let written = false;
  try {
    await file.writeFile(data);
    written = true;
  } finally {
    await file.close().catch(() => {});
    if (!written) await rm(path, { force: true }).catch(() => {});
  }
}

/** A new file in `dir` named `filename`, or "name (2).ext" and on where that is taken; its name. */
async function saveNew(dir: string, filename: string, data: string | Uint8Array): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const name = numbered(filename, n);
    try {
      await createNew(join(dir, name), data);
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('no free file name');
}

/**
 * The workspace's .zerog/pasted folder, made where it is missing, as a real path. A cloned
 * repository can bring `.zerog` or `.zerog/pasted` as a link (a symlink, or a junction on Windows)
 * to a folder somewhere else: each folder on the way has to resolve to a folder inside the
 * workspace, or nothing is saved. The .gitignore that keeps the pastes out of git is only ever
 * created, never written over.
 */
async function pasteFolder(root: string): Promise<string> {
  const top = await realpath(root);
  let dir = top;
  for (const name of ['.zerog', 'pasted']) {
    const next = join(dir, name);
    await mkdir(next).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    const real = await realpath(next).catch(() => null);
    if (!real || !below(top, real) || !(await stat(real)).isDirectory()) throw new Error(`${relative(top, next).replace(/\\/g, '/')} in the workspace is not a folder inside it`);
    dir = real;
    if (name === '.zerog')
      await createNew(join(dir, '.gitignore'), PASTE_GITIGNORE).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
  }
  return dir;
}

/** What the window's file requests reach on this computer; tests replace them so nothing opens. */
export type FileHost = Required<Pick<NativeServiceDeps, 'reveal' | 'openFile' | 'clipboard'>>;

/**
 * Files for the window: showing one in its folder, opening one, copying text, and long pastes
 * saved as files in the conversation's workspace (and taken away again on "undo").
 */
export function createFiles(ctx: NativeContext, host: FileHost) {
  const { log } = ctx.deps;

  /** Pastes this server saved, the only files "undo" may delete: the path the window got, and where it was written. */
  const pasted = new Map<string, string>();
  /** Saves a paste under the workspace's .zerog/pasted as a new file; the path in the workspace as the window knows it, and where it went. */
  const savePaste = async (root: string, filename: string, data: string | Uint8Array): Promise<{ path: string; rel: string }> => {
    const dir = await pasteFolder(root);
    const name = await saveNew(dir, filename, data);
    const path = join(root, '.zerog', 'pasted', name);
    pasted.set(path, join(dir, name));
    return { path, rel: relative(root, path).replace(/\\/g, '/') };
  };

  return {
    async reveal(path: string) {
      const result = await host.reveal(path);
      return result === 'ok' ? { ok: true } : { ok: false, code: 'missing' };
    },
    async open(path: string) {
      const result = await host.openFile(path);
      if (result === 'missing') return { ok: false, code: 'missing' };
      return result === 'revealed' ? { ok: true, revealed: true } : { ok: true };
    },
    async copy(text: string) {
      const ok = await host.clipboard(text);
      return { ok };
    },
    /** A long paste saved as a text (or JSON) file; `lines` for the window's note. */
    async pasteText(id: string, text: string) {
      const root = await ctx.workspaceOf(id);
      // Only into the conversation's own local folder, where the agent can read it without asking.
      if (!root) return { ok: false, code: 'no_workspace' };
      const { path } = await savePaste(root, pasteName(text), text);
      log.info('native', `saved a ${text.length}-character paste for ${id.slice(0, 8)}`);
      return { ok: true, path, lines: text.split('\n').length };
    },
    /** A pasted file saved under its own name, made safe; `rel` is its path in the workspace. */
    async pasteFile(id: string, name: string, contentBase64: string) {
      const root = await ctx.workspaceOf(id);
      if (!root) return { ok: false, code: 'no_workspace' };
      const safe = cleanName(name);
      const data = Buffer.from(contentBase64, 'base64');
      const { path, rel } = await savePaste(root, safe, data);
      log.info('native', `saved pasted file ${safe} (${data.length} B) for ${id.slice(0, 8)}`);
      return { ok: true, path, rel };
    },
    async undoPaste(path: string) {
      // Never a file this server did not write itself, moments ago, at the user's paste; removed
      // where it was written, whatever the workspace's folders point at by now.
      const written = pasted.get(path);
      if (!written) return { ok: false, code: 'unknown' };
      pasted.delete(path);
      await rm(written, { force: true });
      return { ok: true };
    },
  };
}
