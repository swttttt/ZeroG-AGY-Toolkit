import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { dirname, posix, win32 } from 'node:path';

/**
 * The system's own way to show a file in its file manager: selected in File
 * Explorer and Finder; on Linux, where there is no common way to select one,
 * its folder is opened. Nothing is run from the file itself.
 */
export function revealCommand(path: string, isDir: boolean, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[]; verbatim: boolean } {
  // explorer.exe wants /select,"path" as one argument, quoted exactly like this.
  if (platform === 'win32') return { cmd: 'explorer.exe', args: [`/select,"${path}"`], verbatim: true };
  if (platform === 'darwin') return { cmd: 'open', args: ['-R', path], verbatim: false };
  return { cmd: 'xdg-open', args: [isDir ? path : dirname(path)], verbatim: false };
}

/** An absolute local path that is safe to hand to the file manager's command line. */
export function revealablePath(path: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!path || path.length > 4096 || /["\0\r\n]/.test(path)) return false;
  return platform === 'win32' ? win32.isAbsolute(path) && /^([a-zA-Z]:\\|\\\\[^\\]+\\)/.test(path) : posix.isAbsolute(path);
}

/** Shows the file or folder in the system's file manager; 'missing' when it is not there. */
export async function revealInFolder(path: string, platform: NodeJS.Platform = process.platform): Promise<'ok' | 'missing'> {
  if (!revealablePath(path, platform)) throw new Error('not an absolute path');
  const info = await stat(path).catch(() => null);
  if (!info) return 'missing';
  const { cmd, args, verbatim } = revealCommand(path, info.isDirectory(), platform);
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
  // explorer.exe exits with 1 even when it worked; only a failure to start is worth noting, and not here.
  child.on('error', () => {});
  child.unref();
  return 'ok';
}
