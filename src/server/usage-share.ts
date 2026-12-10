import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { isAbsolute, join, normalize } from 'node:path';
import { z } from 'zod';
import { WorkspaceNames } from '../host/paths.js';
import type { SessionSummary, ShareDevice, ShareProblem, ShareWriteError, UsageShareStatus } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import type { Logger } from './logger.js';
import { readJson, writeFileAtomic } from './store/atomic.js';
import { exportSettings, type SettingsStore } from './store/settings.js';

/**
 * Multi-device usage through a folder the user already syncs between computers (OneDrive, a NAS,
 * Syncthing…). Each computer writes only its own file, `ZeroG-usage/<device id>.json`, and reads the
 * others'. A file holds call-level token numbers, model names, conversation ids, project folder
 * names (not paths), account short hashes and, only when the user turns it on, conversation
 * titles — never message text. Nothing leaves the computer except through the user's own folder.
 */
export const SHARE_FOLDER = 'ZeroG-usage';
export const SETTINGS_SYNC_FILE = 'settings-sync.json';
const FORMAT = 'zerog-usage';
const VERSION = 1;
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_DEVICES = 32;
const LOOKBACK_DAYS = 400;
const WRITE_EVERY_MS = 10 * 60_000;
const DAY_MS = 86_400_000;
const ID = /^[0-9a-f]{12}$/;

const when = z
  .string()
  .max(40)
  .refine((s) => !Number.isNaN(Date.parse(s)), 'not a time');
const count = z.number().int().min(0).max(1e11);
const millis = z.number().min(0).max(1e9);
const Rec = z.object({
  sessionId: z.string().min(1).max(100),
  ordinal: z.number().int().min(0).max(1e6),
  stepIndex: z.number().int().min(-1).max(1e8),
  time: when.optional(),
  model: z.string().min(1).max(200),
  modelLabel: z.string().max(200).optional(),
  provider: z.string().max(100).optional(),
  input: count,
  cacheRead: count,
  output: count,
  thinking: count,
  ttftMs: millis.optional(),
  streamMs: millis.optional(),
  contextUsed: count,
  contextMax: count,
  checkpointIndex: z.number().int().min(-1).max(1e6),
  retries: z.number().int().min(0).max(10_000),
  account: z.string().regex(ID).optional(),
});
const Sess = z.object({
  id: z.string().min(1).max(100),
  workspace: z.string().max(260),
  title: z.string().max(300).optional(),
  modifiedAt: when.optional(),
});
const Head = z.object({ format: z.literal(FORMAT), version: z.number().int() });
const ShareFile = z.object({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  device: z.object({ id: z.string().regex(ID), name: z.string().min(1).max(60), platform: z.string().max(20) }),
  generatedAt: when,
  sessions: z.array(Sess).max(200_000),
  records: z.array(Rec).max(2_000_000),
});
export type ShareFileData = z.infer<typeof ShareFile>;

export class ShareError extends Error {
  constructor(
    readonly code: Exclude<ShareWriteError, 'failed'>,
    message: string,
  ) {
    super(message);
  }
}

const folderOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';

/** Checks that ZeroG can keep its files in `dir` and returns the subfolder it uses. */
export async function checkShareFolder(dir: string): Promise<string> {
  if (!dir || !isAbsolute(dir)) throw new ShareError('not_absolute', 'the shared folder must be a full path');
  const root = normalize(dir);
  let isDir: boolean;
  try {
    isDir = (await stat(root)).isDirectory();
  } catch {
    throw new ShareError('not_found', 'the shared folder does not exist');
  }
  if (!isDir) throw new ShareError('not_dir', 'the shared folder is a file');
  const sub = join(root, SHARE_FOLDER);
  try {
    await mkdir(sub, { recursive: true });
    const probe = join(sub, `.write-check-${randomBytes(4).toString('hex')}`);
    await writeFile(probe, '');
    await rm(probe, { force: true });
  } catch {
    throw new ShareError('not_writable', 'ZeroG cannot write in the shared folder');
  }
  return sub;
}

/** Where this computer's calls come from (the same sources the usage page reads). */
export interface ShareSource {
  sessions(): Promise<SessionSummary[]>;
  records(sessions: readonly SessionSummary[]): Promise<GenerationRecord[]>;
  /** Account signed in at a moment, from ZeroG's own sign-in log. */
  accountAt(): (time: number) => string | null | undefined;
}

/** Other computers' calls and conversations, ready to merge with this computer's. */
export interface RemoteUsage {
  records: GenerationRecord[];
  sessions: SessionSummary[];
  names: Map<string, string>;
}

interface CacheEntry {
  key: string;
  file?: ShareFileData;
  problem?: ShareProblem;
}

export class UsageShare {
  private id?: string;
  private readonly cache = new Map<string, CacheEntry>();
  private last?: { at: string; records: number; sessions: number; bytes: number };
  private writeError?: ShareWriteError;
  private writing?: Promise<void>;
  private pending?: NodeJS.Timeout;

  constructor(
    private readonly o: { dataDir: string; settings: SettingsStore; source: ShareSource; log: Logger; now?: () => Date },
  ) {}

  get enabled(): boolean {
    return this.o.settings.get().shareDir !== '';
  }

  hostName(): string {
    return hostname().trim().slice(0, 60) || 'Computer';
  }

  deviceName(): string {
    return this.o.settings.get().shareDeviceName || this.hostName();
  }

  /** A random id made once per ZeroG data folder; it says nothing about the computer. */
  async deviceId(): Promise<string> {
    if (this.id) return this.id;
    const file = join(this.o.dataDir, 'device.json');
    const raw = (await readJson(file).catch(() => undefined)) as { id?: unknown } | undefined;
    const known = typeof raw?.id === 'string' && ID.test(raw.id) ? raw.id : undefined;
    const id = known ?? randomBytes(6).toString('hex');
    if (!known) await writeFileAtomic(file, JSON.stringify({ id }));
    this.id = id;
    return id;
  }

  /** This computer's file: its own calls from the last ~13 months. */
  async build(): Promise<ShareFileData> {
    const now = this.o.now?.() ?? new Date();
    const s = this.o.settings.get();
    const since = now.getTime() - LOOKBACK_DAYS * DAY_MS;
    const list = (await this.o.source.sessions()).filter((x) => !x.modifiedAt || Date.parse(x.modifiedAt) >= since);
    const records = await this.o.source.records(list);
    const accountAt = this.o.source.accountAt();
    const used = new Set<string>();
    const out: ShareFileData['records'] = [];
    for (const r of records) {
      if (r.device) continue;
      const t = r.time ? Date.parse(r.time) : NaN;
      if (Number.isFinite(t) && t < since) continue;
      const account = Number.isFinite(t) ? accountAt(t) : undefined;
      out.push({
        sessionId: r.sessionId,
        ordinal: r.ordinal,
        stepIndex: r.stepIndex,
        ...(r.time ? { time: r.time } : {}),
        model: r.model,
        ...(r.modelLabel ? { modelLabel: r.modelLabel } : {}),
        ...(r.provider ? { provider: r.provider } : {}),
        input: r.input,
        cacheRead: r.cacheRead,
        output: r.output,
        thinking: r.thinking,
        ...(r.ttftMs !== undefined ? { ttftMs: r.ttftMs } : {}),
        ...(r.streamMs !== undefined ? { streamMs: r.streamMs } : {}),
        contextUsed: r.contextUsed,
        contextMax: r.contextMax,
        checkpointIndex: r.checkpointIndex,
        retries: r.retries,
        ...(typeof account === 'string' && ID.test(account) ? { account } : {}),
      });
      used.add(r.sessionId);
    }
    const sessions = list
      .filter((x) => used.has(x.id))
      .map((x) => ({
        id: x.id,
        workspace: folderOf(x.workspaces[0] ?? '').slice(0, 260),
        ...(s.shareTitles && x.title ? { title: x.title.slice(0, 300) } : {}),
        ...(x.modifiedAt ? { modifiedAt: x.modifiedAt } : {}),
      }));
    return {
      format: FORMAT,
      version: VERSION,
      device: { id: await this.deviceId(), name: this.deviceName(), platform: process.platform },
      generatedAt: now.toISOString(),
      sessions,
      records: out,
    };
  }

  /** Writes this computer's file now; one write at a time. */
  write(): Promise<void> {
    if (this.writing) return this.writing;
    this.writing = (async () => {
      const dir = this.o.settings.get().shareDir;
      if (!dir) return;
      try {
        const sub = await checkShareFolder(dir);
        const file = await this.build();
        const body = JSON.stringify(file);
        await writeFileAtomic(join(sub, `${file.device.id}.json`), body);
        this.last = { at: file.generatedAt, records: file.records.length, sessions: file.sessions.length, bytes: Buffer.byteLength(body) };
        this.writeError = undefined;
      } catch (error) {
        this.writeError = error instanceof ShareError ? error.code : 'failed';
        this.o.log.warn('share', `usage file not written: ${(error as Error).message}`);
        throw error;
      }
    })().finally(() => {
      this.writing = undefined;
    });
    return this.writing;
  }

  /** Cancels a scheduled write and writes at once (after the user changed the folder or name). */
  writeNow(): Promise<void> {
    if (this.pending) clearTimeout(this.pending);
    this.pending = undefined;
    return this.write();
  }

  /** Other computers' files, validated; a bad file is reported, never fatal. */
  async others(): Promise<{ devices: ShareDevice[]; files: ShareFileData[] }> {
    const dir = this.o.settings.get().shareDir;
    if (!dir) return { devices: [], files: [] };
    const sub = join(normalize(dir), SHARE_FOLDER);
    const own = await this.deviceId();
    let names: string[];
    try {
      names = (await readdir(sub)).filter((n) => /^[0-9a-f]{12}\.json$/.test(n) && n !== `${own}.json`).sort().slice(0, MAX_DEVICES);
    } catch {
      return { devices: [], files: [] };
    }
    const devices: ShareDevice[] = [];
    const files: ShareFileData[] = [];
    for (const n of names) {
      const id = n.slice(0, 12);
      const entry = await this.load(join(sub, n), id);
      if (entry.file) {
        files.push(entry.file);
        devices.push({ id, name: entry.file.device.name, platform: entry.file.device.platform, local: false, generatedAt: entry.file.generatedAt, records: entry.file.records.length, sessions: entry.file.sessions.length });
      } else devices.push({ id, name: id, platform: '', local: false, records: 0, sessions: 0, problem: entry.problem ?? 'invalid' });
    }
    for (const id of this.cache.keys()) if (!names.includes(`${id}.json`)) this.cache.delete(id);
    return { devices, files };
  }

  /**
   * Changes whenever what others() reads does (the folder setting, a file added, removed or
   * rewritten), from file names, sizes and change times only, so a caller can keep what it built
   * from remote() until then.
   */
  async signature(): Promise<string> {
    const dir = this.o.settings.get().shareDir;
    if (!dir) return '';
    const sub = join(normalize(dir), SHARE_FOLDER);
    const own = await this.deviceId();
    let names: string[];
    try {
      names = (await readdir(sub)).filter((n) => /^[0-9a-f]{12}\.json$/.test(n) && n !== `${own}.json`).sort().slice(0, MAX_DEVICES);
    } catch {
      return `${dir}|-`;
    }
    const parts = await Promise.all(names.map(async (n) => `${n}=${await stat(join(sub, n)).then((st) => `${st.mtimeMs}:${st.size}`, () => '-')}`));
    return `${dir}|${parts.join(',')}`;
  }

  private async load(path: string, id: string): Promise<CacheEntry> {
    let key: string;
    let size: number;
    try {
      const st = await stat(path);
      key = `${st.mtimeMs}:${st.size}`;
      size = st.size;
    } catch {
      return { key: '', problem: 'unreadable' };
    }
    const hit = this.cache.get(id);
    if (hit?.key === key) return hit;
    let entry: CacheEntry;
    if (size > MAX_BYTES) entry = { key, problem: 'too_large' };
    else {
      try {
        const raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
        const head = Head.safeParse(raw);
        if (head.success && head.data.version > VERSION) entry = { key, problem: 'version' };
        else {
          const parsed = ShareFile.safeParse(raw);
          entry = parsed.success && parsed.data.device.id === id ? { key, file: parsed.data } : { key, problem: 'invalid' };
        }
      } catch {
        // Half-synced or locked by the sync client: try again on the next read.
        return { key: '', problem: 'unreadable' };
      }
    }
    this.cache.set(id, entry);
    return entry;
  }

  /**
   * Other computers' calls, tagged with their device. A project folder name that matches exactly
   * one folder on this computer joins it; a conversation this computer also has is skipped.
   */
  async remote(local: readonly SessionSummary[]): Promise<RemoteUsage> {
    const { files } = await this.others();
    const names = new Map<string, string>();
    const records: GenerationRecord[] = [];
    const sessions: SessionSummary[] = [];
    if (!files.length) return { records, sessions, names };
    const folders = new WorkspaceNames();
    folders.learn(local.flatMap((s) => s.workspaces));
    const seen = new Set(local.map((s) => s.id));
    for (const f of files) {
      names.set(f.device.id, f.device.name);
      const mine = new Set<string>();
      for (const s of f.sessions) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        mine.add(s.id);
        sessions.push({ id: s.id, title: s.title ?? '', status: 'remote', running: false, stepCount: 0, workspaces: s.workspace ? [folders.resolve(s.workspace)] : [], ...(s.modifiedAt ? { modifiedAt: s.modifiedAt } : {}) });
      }
      for (const r of f.records) if (mine.has(r.sessionId)) records.push({ ...r, device: f.device.id });
    }
    return { records, sessions, names };
  }

  async status(): Promise<UsageShareStatus> {
    const s = this.o.settings.get();
    const id = await this.deviceId();
    const { devices } = await this.others();
    const self: ShareDevice = { id, name: this.deviceName(), platform: process.platform, local: true, records: this.last?.records ?? 0, sessions: this.last?.sessions ?? 0, ...(this.last ? { generatedAt: this.last.at } : {}) };
    return {
      enabled: s.shareDir !== '',
      dir: s.shareDir,
      folder: SHARE_FOLDER,
      deviceId: id,
      deviceName: this.deviceName(),
      hostName: this.hostName(),
      shareTitles: s.shareTitles,
      ...(this.last ? { lastWrite: { at: this.last.at, records: this.last.records, bytes: this.last.bytes } } : {}),
      ...(this.writeError ? { writeError: this.writeError } : {}),
      devices: s.shareDir ? [self, ...devices] : [],
    };
  }

  /** Deletes this computer's own file from the shared folder (other computers' files are never touched). */
  async removeOwn(): Promise<boolean> {
    const dir = this.o.settings.get().shareDir;
    if (!dir) return false;
    const file = join(normalize(dir), SHARE_FOLDER, `${await this.deviceId()}.json`);
    try {
      await stat(file);
    } catch {
      return false;
    }
    await rm(file, { force: true });
    this.last = undefined;
    return true;
  }

  /** Writes sanitized non-local settings to the shared folder for cross-device sync. */
  async pushSettings(appVersion: string): Promise<{ path: string; exportedAt: string }> {
    const dir = this.o.settings.get().shareDir;
    const sub = await checkShareFolder(dir);
    const payload = exportSettings(this.o.settings.get(), appVersion, this.o.now?.() ?? new Date());
    const path = join(sub, SETTINGS_SYNC_FILE);
    await writeFileAtomic(path, `${JSON.stringify(payload, null, 2)}\n`);
    return { path, exportedAt: payload.exportedAt };
  }

  /** Reads the shared settings-sync.json file (for planImport preview or import). */
  async readSharedSettings(): Promise<unknown> {
    const dir = this.o.settings.get().shareDir;
    if (!dir) throw new ShareError('not_found', 'shared folder is not configured');
    const path = join(normalize(dir), SHARE_FOLDER, SETTINGS_SYNC_FILE);
    const raw = await readJson(path).catch(() => undefined);
    if (!raw) throw new ShareError('not_found', 'no shared settings file has been pushed yet');
    return raw;
  }

  /** Writes every ten minutes while sharing is on, and soon after the folder, name or title choice changes. */
  start(): () => void {
    const run = () => {
      if (this.enabled) this.write().catch(() => {});
    };
    const every = setInterval(run, WRITE_EVERY_MS);
    every.unref?.();
    const first = setTimeout(run, 20_000);
    first.unref?.();
    const off = this.o.settings.subscribe((next, prev) => {
      if (next.shareDir === prev.shareDir && next.shareDeviceName === prev.shareDeviceName && next.shareTitles === prev.shareTitles) return;
      if (next.shareDir !== prev.shareDir) {
        this.cache.clear();
        this.last = undefined;
        this.writeError = undefined;
      }
      if (this.pending) clearTimeout(this.pending);
      this.pending = setTimeout(() => {
        this.pending = undefined;
        run();
      }, 1500);
      this.pending.unref?.();
    });
    return () => {
      clearInterval(every);
      clearTimeout(first);
      if (this.pending) clearTimeout(this.pending);
      off();
    };
  }
}
