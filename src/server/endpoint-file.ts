// ~/.zerog/endpoint.json: how programs on this computer (the `zerog` command line,
// the MCP server other agents start) reach the running ZeroG service.
//
//   { "v": 1, "port": 47810, "token": "<64 hex>", "pid": 1234, "version": "0.4.5",
//     "at": "<ISO time>", "node": "<runtime path>", "runAsNode": true }
//
// The token is a second credential next to Antigravity's sidecar token, made fresh
// on every start and accepted only from loopback as `Authorization: Bearer <token>`
// (src/server/http.ts). The file is owner-only (0600 on POSIX; Windows keeps the
// user-profile ACL), written atomically, and removed again on exit.
import { randomBytes } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { writeFileAtomic } from './store/atomic.js';

export const ENDPOINT_FILE = 'endpoint.json';

export interface EndpointInfo {
  v: 1;
  port: number;
  /** 32 random bytes, hex. */
  token: string;
  /** The ZeroG service's process. */
  pid: number;
  /** ZeroG's version. */
  version: string;
  /** When the file was written. */
  at: string;
  /** The runtime ZeroG runs on (process.execPath): Antigravity's own, or Node.js. */
  node: string;
  /** That runtime needs ELECTRON_RUN_AS_NODE=1 to act as Node.js. */
  runAsNode: boolean;
}

/** ~/.zerog */
export const defaultEndpointDir = (home = homedir()): string => join(home, '.zerog');
export const endpointPath = (dir = defaultEndpointDir()): string => join(dir, ENDPOINT_FILE);

/** A fresh local token: 32 random bytes as 64 hex digits. */
export function createLocalToken(): string {
  return randomBytes(32).toString('hex');
}

const TOKEN = /^[0-9a-f]{64}$/;

/** The file's content when it has the right shape, otherwise null. */
export function parseEndpoint(value: unknown): EndpointInfo | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  const port = o.port;
  const pid = o.pid;
  if (o.v !== 1) return null;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65_535) return null;
  if (typeof o.token !== 'string' || !TOKEN.test(o.token)) return null;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid < 1) return null;
  return {
    v: 1,
    port,
    token: o.token,
    pid,
    version: typeof o.version === 'string' ? o.version.slice(0, 64) : '',
    at: typeof o.at === 'string' ? o.at.slice(0, 64) : '',
    node: typeof o.node === 'string' ? o.node.slice(0, 4096) : '',
    runAsNode: o.runAsNode === true,
  };
}

export interface EndpointInput {
  port: number;
  token: string;
  version: string;
  pid?: number;
  node?: string;
  runAsNode?: boolean;
  at?: string;
}

/** Writes ~/.zerog/endpoint.json (atomically, owner-only). Returns what was written. */
export async function writeEndpoint(info: EndpointInput, dir = defaultEndpointDir()): Promise<EndpointInfo> {
  const data: EndpointInfo = {
    v: 1,
    port: info.port,
    token: info.token,
    pid: info.pid ?? process.pid,
    version: info.version,
    at: info.at ?? new Date().toISOString(),
    node: info.node ?? process.execPath,
    runAsNode: info.runAsNode ?? process.env.ELECTRON_RUN_AS_NODE === '1',
  };
  if (!parseEndpoint(data)) throw new Error('endpoint: port, token or pid is not valid');
  await writeFileAtomic(endpointPath(dir), `${JSON.stringify(data, null, 2)}\n`);
  return data;
}

/** Reads a given endpoint file; null when it is missing or not an endpoint file. */
export async function readEndpointFile(file: string): Promise<EndpointInfo | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    return parseEndpoint(JSON.parse(text));
  } catch {
    return null;
  }
}

export function readEndpoint(dir = defaultEndpointDir()): Promise<EndpointInfo | null> {
  return readEndpointFile(endpointPath(dir));
}

/**
 * Removes the endpoint file, but only while it still names `pid`: a newer ZeroG
 * (an update, a second Antigravity window) may have written its own since.
 * Synchronous so it can run from process.on('exit'). Returns whether it removed the file.
 */
export function removeEndpoint(dir = defaultEndpointDir(), pid = process.pid): boolean {
  const file = endpointPath(dir);
  try {
    const current = parseEndpoint(JSON.parse(readFileSync(file, 'utf8')));
    if (current?.pid !== pid) return false;
    unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}
