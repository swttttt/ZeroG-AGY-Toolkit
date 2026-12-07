// Stable launchers for the command line and the MCP server, in ~/.zerog/bin.
//
// The programs themselves live in the running version slot
// (sidecars/hub/app/<version>/bin/zerog.mjs, zerog-mcp.mjs), whose path changes with
// every update. The service rewrites these small files on start so they always point
// at the running version:
//
//   zerog.mjs, zerog-mcp.mjs   import() the slot's program by absolute file URL
//   zerog.cmd, zerog-mcp.cmd   Windows: run them with the recorded runtime
//   zerog, zerog-mcp           macOS / Linux: the same as sh scripts (0755)
//
// The runtime is the one ZeroG runs on (Antigravity's own, with ELECTRON_RUN_AS_NODE=1,
// or Node.js). ZeroG never edits another program's MCP configuration: it only offers
// the snippet below for the user to copy.
import { existsSync } from 'node:fs';
import { chmod, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileAtomic } from './store/atomic.js';

export const CLI_PROGRAM = 'zerog.mjs';
export const MCP_PROGRAM = 'zerog-mcp.mjs';

export interface ShimOptions {
  /** The running slot's bin folder (holds zerog.mjs and zerog-mcp.mjs). */
  binDir: string;
  home?: string;
  /** The runtime to start them with: process.execPath. */
  node?: string;
  /** The runtime is Electron and needs ELECTRON_RUN_AS_NODE=1. */
  runAsNode?: boolean;
  /** Which system's launchers to produce (planShims); installShims writes for this computer. */
  platform?: NodeJS.Platform;
}

export interface McpServerEntry {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface ShimResult {
  /** ~/.zerog/bin */
  dir: string;
  /** What to run: `zerog` / `zerog-mcp` (sh) or `zerog.cmd` / `zerog-mcp.cmd` (Windows). */
  cli: string;
  mcp: string;
  /** The .mjs shims the launchers start. */
  cliModule: string;
  mcpModule: string;
  /** Files rewritten this time (the rest already had this content). */
  written: string[];
  /** For the user to copy into an MCP client's configuration. */
  mcpConfig: { mcpServers: { zerog: McpServerEntry } };
}

export interface ShimFile {
  path: string;
  content: string;
  executable: boolean;
}

const HEADER = 'Written by ZeroG-AGY-Toolkit each time it starts; points at the running version.';

/** sh single quotes: 'it'\''s'. */
const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** Inside a quoted .cmd argument only % is special (delayed expansion is off). */
const cmdQuote = (s: string) => `"${s.replace(/%/g, '%%')}"`;

/** The launcher files and the MCP snippet for these options; nothing is written. */
export function planShims(opts: ShimOptions): { files: ShimFile[]; result: Omit<ShimResult, 'written'> } {
  const platform = opts.platform ?? process.platform;
  const windows = platform === 'win32';
  const path = windows ? win32 : posix;
  const home = opts.home ?? homedir();
  const node = opts.node ?? process.execPath;
  const runAsNode = opts.runAsNode ?? process.env.ELECTRON_RUN_AS_NODE === '1';
  const dir = path.join(home, '.zerog', 'bin');
  if (/[\r\n"]/.test(node) || /[\r\n"]/.test(dir) || /[\r\n"]/.test(opts.binDir)) throw new Error('cli shims: a path contains a quote or a line break');

  const files: ShimFile[] = [];
  const entry = (program: string, launcher: string) => {
    const module = path.join(dir, program);
    const target = pathToFileURL(path.join(opts.binDir, program), { windows }).href;
    files.push({ path: module, content: `// ${HEADER}\nawait import(${JSON.stringify(target)});\n`, executable: false });
    if (windows) {
      const lines = ['@echo off', `rem ${HEADER}`, 'setlocal', ...(runAsNode ? ['set "ELECTRON_RUN_AS_NODE=1"'] : []), `${cmdQuote(node)} ${cmdQuote(module)} %*`, 'exit /b %ERRORLEVEL%'];
      files.push({ path: path.join(dir, `${launcher}.cmd`), content: `${lines.join('\r\n')}\r\n`, executable: false });
      return { module, launcher: path.join(dir, `${launcher}.cmd`) };
    }
    const lines = ['#!/bin/sh', `# ${HEADER}`, ...(runAsNode ? ['ELECTRON_RUN_AS_NODE=1', 'export ELECTRON_RUN_AS_NODE'] : []), `exec ${shQuote(node)} ${shQuote(module)} "$@"`];
    files.push({ path: path.join(dir, launcher), content: `${lines.join('\n')}\n`, executable: true });
    return { module, launcher: path.join(dir, launcher) };
  };
  const cli = entry(CLI_PROGRAM, 'zerog');
  const mcp = entry(MCP_PROGRAM, 'zerog-mcp');

  // Windows: MCP clients start programs without a shell, which cannot run a .cmd file,
  // so the entry names the runtime itself. Elsewhere the sh launcher is the stable name.
  const server: McpServerEntry = windows
    ? { command: node, args: [mcp.module], ...(runAsNode ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}) }
    : { command: mcp.launcher, args: [] };
  return {
    files,
    result: { dir, cli: cli.launcher, mcp: mcp.launcher, cliModule: cli.module, mcpModule: mcp.module, mcpConfig: { mcpServers: { zerog: server } } },
  };
}

/**
 * Writes the launchers to ~/.zerog/bin, rewriting only files whose content changed.
 * Returns null when the slot has no command-line programs (a development build).
 */
export async function installShims(opts: Omit<ShimOptions, 'platform'>): Promise<ShimResult | null> {
  if (!existsSync(join(opts.binDir, CLI_PROGRAM)) || !existsSync(join(opts.binDir, MCP_PROGRAM))) return null;
  const { files, result } = planShims({ ...opts, platform: process.platform });
  const written: string[] = [];
  const windows = process.platform === 'win32';
  for (const f of files) {
    const current = await readFile(f.path, 'utf8').catch(() => null);
    if (current !== f.content) {
      await writeFileAtomic(f.path, f.content);
      written.push(f.path);
    }
    if (f.executable && !windows) {
      const mode = (await stat(f.path)).mode & 0o777;
      if (mode !== 0o755) await chmod(f.path, 0o755);
    }
  }
  return { ...result, written };
}
