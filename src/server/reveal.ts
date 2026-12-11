import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { dirname, posix, win32 } from 'node:path';
import { isNetworkOrDevicePath } from '../platform/local-path.js';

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

/**
 * An absolute path on this computer's own disks that is safe to hand to the file manager's command
 * line. Network shares (\\host\share, //host/share) and device paths are refused before anything
 * touches them: on Windows even checking that one exists connects to the host and offers the user's
 * sign-in (an NTLM hash), as for preview (src/platform/local-path.ts). On Windows only drive paths
 * pass, and no colon after the drive's, which would name an alternate data stream.
 */
export function revealablePath(path: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!path || path.length > 4096 || /["\0\r\n]/.test(path) || isNetworkOrDevicePath(path)) return false;
  return platform === 'win32' ? /^[a-zA-Z]:\\/.test(path) && !path.slice(2).includes(':') : posix.isAbsolute(path);
}

/** Why a path is refused, for the error the caller shows. */
function refusal(path: string): Error {
  return new Error(isNetworkOrDevicePath(path) ? 'network share and device paths are not opened' : 'not an absolute path');
}

/** Shows the file or folder in the system's file manager; 'missing' when it is not there. */
export async function revealInFolder(path: string, platform: NodeJS.Platform = process.platform): Promise<'ok' | 'missing'> {
  if (!revealablePath(path, platform)) throw refusal(path);
  const info = await stat(path).catch(() => null);
  if (!info) return 'missing';
  const { cmd, args, verbatim } = revealCommand(path, info.isDirectory(), platform);
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
  // explorer.exe exits with 1 even when it worked; only a failure to start is worth noting, and not here.
  child.on('error', () => {});
  child.unref();
  return 'ok';
}

/** The system's own way to open a file or folder in its default application. */
export function openCommand(path: string, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[] } {
  if (platform === 'win32') return { cmd: 'explorer.exe', args: [path] };
  if (platform === 'darwin') return { cmd: 'open', args: [path] };
  return { cmd: 'xdg-open', args: [path] };
}

// ── What opening would run ────────────────────────────────────────────

const SHELL_SCRIPTS = ['sh', 'bash', 'zsh', 'ksh', 'csh', 'tcsh', 'fish'];
/** Windows programs, also for macOS and Linux, where Wine or CrossOver may claim them. */
const WINDOWS_PROGRAMS = ['exe', 'com', 'scr', 'pif', 'msi', 'bat', 'cmd', 'lnk'];
/**
 * Kinds of file that opening (a double-click) runs, installs, hands to an interpreter, or follows to
 * somewhere else (a shortcut's target, a network location), per system. Opening a file through the
 * system's default app is only safe for documents; these are shown in their folder instead.
 */
const RUNNABLE: Record<'win32' | 'darwin' | 'linux', ReadonlySet<string>> = {
  win32: new Set([
    ...WINDOWS_PROGRAMS,
    ...SHELL_SCRIPTS, // Git for Windows runs these in Git Bash
    // Programs, control panel items, consoles and installers
    'cpl', 'msc', 'msp', 'mst', 'msu', 'appx', 'appxbundle', 'msix', 'msixbundle', 'appinstaller', 'application', 'appref-ms', 'xbap', 'gadget', 'diagcab', 'xll',
    // Scripts run by Windows Script Host, mshta, PowerShell or an installed interpreter
    'vb', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'wsc', 'ws', 'sct', 'hta', 'ps1', 'ps1xml', 'ps2', 'ps2xml', 'psc1', 'psc2', 'psm1', 'psd1',
    'msh', 'msh1', 'msh2', 'mshxml', 'msh1xml', 'msh2xml', 'py', 'pyw', 'pyz', 'pyzw', 'pyc', 'pl', 'jar', 'jnlp', 'chm', 'hlp', 'reg', 'inf',
    // Shortcuts and files that point somewhere else, a network share included
    'url', 'website', 'scf', 'shb', 'shs', 'xnk', 'library-ms', 'search-ms', 'searchconnector-ms', 'settingcontent-ms', 'theme', 'themepack', 'deskthemepack', 'rdp', 'wsb',
  ]),
  darwin: new Set([
    ...WINDOWS_PROGRAMS,
    ...SHELL_SCRIPTS,
    // App and plug-in bundles (folders the system runs or installs), installers, Terminal and Python Launcher scripts
    'app', 'prefpane', 'saver', 'workflow', 'action', 'kext', 'osax', 'pkg', 'mpkg', 'command', 'tool', 'terminal', 'py', 'pyw', 'jar', 'jnlp',
    // Locations Finder follows: a file, a web address (file:// included) or a network share
    'fileloc', 'webloc', 'inetloc', 'afploc', 'smbloc', 'ftploc',
  ]),
  linux: new Set([...WINDOWS_PROGRAMS, ...SHELL_SCRIPTS, 'desktop', 'run', 'appimage', 'jar', 'jnlp', 'deb', 'rpm', 'snap', 'flatpak', 'flatpakref', 'flatpakrepo']),
};

/** The extension, lower case and without the dot; Windows drops trailing dots and spaces from names, so they are dropped here too. */
function extensionOf(path: string, platform: NodeJS.Platform): string {
  const name = platform === 'win32' ? win32.basename(path).replace(/[. ]+$/, '') : posix.basename(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/**
 * Whether opening this file or folder with the system's default app would run something rather
 * than show a document: its kind is in the list above or, on Windows, in PATHEXT (the kinds the
 * system runs by name); on macOS and Linux also a file with an executable bit (`open` runs a Unix
 * executable in Terminal, and file managers offer to run one).
 */
export function opensAsProgram(path: string, info: { isFile: boolean; mode: number }, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  const ext = extensionOf(path, platform);
  const key = platform === 'win32' || platform === 'darwin' ? platform : 'linux';
  if (ext && RUNNABLE[key].has(ext)) return true;
  if (platform === 'win32') {
    const pathext = (env.PATHEXT ?? '').split(';').map((e) => e.trim().replace(/^\./, '').toLowerCase());
    return !!ext && pathext.includes(ext);
  }
  return info.isFile && (info.mode & 0o111) !== 0;
}

export interface OpenDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  /** Starts the file manager; tests replace it so nothing opens. */
  spawn?: (cmd: string, args: string[], options: { detached: true; stdio: 'ignore'; windowsVerbatimArguments: boolean }) => { on(event: 'error', listener: () => void): unknown; unref(): void };
}

/**
 * Opens an existing local file or folder in the system's default application, as a double-click
 * would; one that opening would run (a program, script, installer or shortcut, see opensAsProgram)
 * is shown in its folder instead. Both its own name and, through any link, the name of what it
 * points at are checked. Says what happened: 'opened', 'revealed', or 'missing' when it is gone.
 */
export async function openOrReveal(path: string, deps: OpenDeps = {}): Promise<'opened' | 'revealed' | 'missing'> {
  const platform = deps.platform ?? process.platform;
  if (!revealablePath(path, platform)) throw refusal(path);
  const info = await stat(path).catch(() => null);
  if (!info) return 'missing';
  const target = await realpath(path).catch(() => path);
  const kind = { isFile: info.isFile(), mode: info.mode };
  const env = deps.env ?? process.env;
  const reveal = opensAsProgram(path, kind, platform, env) || (target !== path && opensAsProgram(target, kind, platform, env));
  const run = deps.spawn ?? spawn;
  const command = reveal ? revealCommand(path, info.isDirectory(), platform) : { ...openCommand(path, platform), verbatim: false };
  const child = run(command.cmd, command.args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: command.verbatim });
  child.on('error', () => {});
  child.unref();
  return reveal ? 'revealed' : 'opened';
}

/**
 * openOrReveal for callers that only tell found from missing: 'ok' also when the file was shown in
 * its folder instead of being opened.
 */
export async function openInDefaultApp(path: string, platform: NodeJS.Platform = process.platform): Promise<'ok' | 'missing'> {
  return (await openOrReveal(path, { platform })) === 'missing' ? 'missing' : 'ok';
}

const MAX_CLIPBOARD_CHARS = 2_000_000;

function runClipboardTool(cmd: string, args: string[], text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, 5000);
    child.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(text, 'utf8');
  });
}

/** Writes plain text to the OS clipboard as a fallback when renderer clipboard APIs are blocked. */
export async function copyToClipboard(text: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!text || text.length > MAX_CLIPBOARD_CHARS) return false;
  if (platform === 'darwin') return runClipboardTool('/usr/bin/pbcopy', [], text);
  if (platform === 'win32') {
    return runClipboardTool('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())'], text);
  }
  if (env.WAYLAND_DISPLAY && (await runClipboardTool('wl-copy', [], text))) return true;
  if (await runClipboardTool('xclip', ['-selection', 'clipboard'], text)) return true;
  return runClipboardTool('xsel', ['--clipboard', '--input'], text);
}
