// The update manager: looks for new releases of ZeroG on GitHub, downloads
// and checks the package for this computer, backs up, switches to the new
// version in place, and confirms or undoes the switch after the restart.
// It runs in the ZeroG sidecar, apart from everything else: no other module
// waits on it, and nothing it does can stop ZeroG or Antigravity from working.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { Logger } from '../server/logger.js';
import { readJson, writeFileAtomic } from '../server/store/atomic.js';
import type { PlatformAdapter, RestartResult } from '../platform/adapter.js';
import { LOCALES, type NativeUpdate } from '../shared/api.js';
import type {
  UpdateErrorCode,
  UpdateErrorInfo,
  UpdateHistoryEntry,
  UpdateNotice,
  UpdatePhase,
  UpdateProgress,
  UpdateRelease,
  UpdateSettings,
  UpdateStatus,
  UpdateStep,
  UpdateStepId,
} from '../shared/update.js';
import { ApplyError, applyPackage, rollbackSlot, verifySlot } from './apply.js';
import { DownloadError, download } from './download.js';
import { fetchReleases, FeedError, type FeedCache, type ReleaseAsset, type ReleaseInfo } from './github.js';
import type { UpdateHistory } from './history.js';
import { readPluginPackage } from './package.js';
import { CHECKSUMS_FILE, SIGNATURE_FILE, selectUpdate, type Candidate } from './select.js';
import { isNewer } from './semver.js';
import { noteHighlights } from './notes.js';
import { hasSlot, LEGACY, markHealthy, readPointer, retireOlder } from './slots.js';
import { parseChecksums, sha256, verifySignature } from './verify.js';
import { ZipError } from './zip.js';

const STEPS: UpdateStepId[] = ['prepare', 'download', 'verify', 'backup', 'apply', 'validate'];
const BUSY: UpdatePhase[] = ['downloading', 'verifying', 'backing-up', 'applying', 'validating', 'reloading', 'rolling-back'];
const MIN = 60_000;
const SMALL_FILE = 1024 * 1024;
/** How long after a switch Antigravity's window may still say "updated to …". */
const JUST_UPDATED_MS = 2 * MIN;
/** The release's metadata file; from 0.6.2 on it brings the notes' leads in other languages. */
const RELEASE_META = 'release.json';
/** Versions whose translated leads are kept: the one found and the one running are enough. */
const HIGHLIGHT_VERSIONS = 4;
const Highlights = z.record(z.string(), z.array(z.string().max(500)).max(100));
const ReleaseMeta = z.object({ version: z.string(), highlights: Highlights.optional() });
type Highlights = Record<string, string[]>;

/** The languages ZeroG has, each with a list of strings; anything else is dropped. */
function cleanHighlights(raw: unknown): Highlights | null {
  const parsed = Highlights.safeParse(raw);
  if (!parsed.success) return null;
  const out = Object.fromEntries(Object.entries(parsed.data).filter(([lang]) => (LOCALES as readonly string[]).includes(lang) && lang !== 'en'));
  return Object.keys(out).length ? out : null;
}

interface State {
  feed?: FeedCache;
  lastCheckAt?: string;
  lastCheckError?: UpdateErrorInfo | null;
  failures: number;
  backoffUntil?: number;
  snooze?: { version: string; until: string };
  skipped: string[];
  /** Versions a system notification was already shown for. */
  notified: string[];
  /** A notice the UI has not acknowledged yet. */
  notice?: UpdateNotice | null;
  /** Update ids whose outcome was already recorded at a start. */
  handled: string[];
  /** Versions that were rolled back after an update: offered, never installed automatically. */
  failed: string[];
  /** A downloaded package that passed every check, ready to install. */
  downloaded?: { version: string; path: string; sha256: string; bytes: number; signature: 'ok' | 'unsigned' };
  /**
   * Per version, the notes' entry leads in other languages, from its release.json, kept only when
   * that file matched the release's checksum list. (Earlier builds kept them unchecked under
   * "highlights"; those are dropped.)
   */
  checkedHighlights?: Record<string, Highlights>;
}

export interface UpdateManagerOptions {
  version: string;
  /** owner/name of the official repository; null in builds without one. */
  repo: string | null;
  /** Ed25519 public key (PEM) of the release signing key; null when releases are not signed. */
  publicKey: string | null;
  dataDir: string;
  adapter: PlatformAdapter;
  settings: () => UpdateSettings;
  subscribe?: (fn: (next: UpdateSettings, prev: UpdateSettings) => void) => () => void;
  log: Logger;
  /** sidecars/hub of the installed plugin this process runs from; null for dev and standalone. */
  hubDir: string | null;
  history: UpdateHistory;
  fetchImpl?: typeof fetch;
  /** Test feed (loopback only); never set in a normal installation. */
  apiBase?: string;
  allowLoopback?: boolean;
  now?: () => Date;
  startupDelayMs?: number;
  tickMs?: number;
  /** Throws when the running server does not answer as it should (used after a switch). */
  selfCheck?: () => Promise<void>;
  /** How long a freshly switched version runs before its start-up check (default 3 s). */
  settleMs?: number;
  /** A new version was found: shown once per version as a system notification. */
  onAvailable?: (release: UpdateRelease) => void;
  /** The interface language: Antigravity's window shows what is new in it when the release brings it. */
  language?: () => string;
}

class StepError extends Error {
  constructor(
    readonly code: UpdateErrorCode,
    message: string,
    readonly rolledBack = false,
  ) {
    super(message);
  }
}

function errorCode(error: unknown): UpdateErrorCode {
  if (error instanceof StepError || error instanceof FeedError || error instanceof DownloadError || error instanceof ApplyError) return error.code;
  if (error instanceof ZipError) return 'bad_package';
  return 'internal';
}

export class UpdateManager {
  private state: State = { failures: 0, skipped: [], notified: [], handled: [], failed: [] };
  private phase: UpdatePhase = 'idle';
  private candidate: Candidate | null = null;
  private progress: UpdateProgress | null = null;
  private steps: UpdateStep[] = [];
  private error: UpdateErrorInfo | null = null;
  private ready: { version: string } | null = null;
  /** The last release notes read for the title bar, by version and language (see highlights). */
  private notesCache: { key: string; notes: ReturnType<typeof noteHighlights> } | null = null;
  /** Versions whose release.json was asked for in this run. */
  private highlightsAsked = new Set<string>();
  /** Set by "update now": the version the ZeroG service restarts into once it is installed. */
  private restartTo: string | null = null;
  private checking: Promise<UpdateStatus> | null = null;
  private job: Promise<void> | null = null;
  /** What the running job does: a full install, or a download in the background. */
  private jobMode: 'full' | 'download' | null = null;
  private abort: AbortController | null = null;
  private timers: NodeJS.Timeout[] = [];
  private unsubscribe: (() => void) | null = null;
  private readonly stateFile: string;
  private readonly now: () => Date;

  constructor(private readonly opts: UpdateManagerOptions) {
    this.stateFile = join(opts.dataDir, 'update-state.json');
    this.now = opts.now ?? (() => new Date());
  }

  // ── lifecycle ──────────────────────────────────────────────────────────

  async load(): Promise<void> {
    const raw = (await readJson(this.stateFile).catch(() => undefined)) as Partial<State> | undefined;
    if (raw && typeof raw === 'object') {
      this.state = {
        ...this.state,
        ...raw,
        failures: Number.isInteger(raw.failures) ? raw.failures! : 0,
        skipped: Array.isArray(raw.skipped) ? raw.skipped.filter((v) => typeof v === 'string') : [],
        notified: Array.isArray(raw.notified) ? raw.notified.slice(-20) : [],
        handled: Array.isArray(raw.handled) ? raw.handled.slice(-50) : [],
        failed: Array.isArray(raw.failed) ? raw.failed.filter((v) => typeof v === 'string').slice(-20) : [],
      };
      delete (this.state as { highlights?: unknown }).highlights;
      const stored = raw.checkedHighlights;
      const kept = Object.entries(stored && typeof stored === 'object' ? stored : {}).flatMap(([version, h]) => {
        const clean = cleanHighlights(h);
        return clean ? [[version, clean] as const] : [];
      });
      if (kept.length) this.state.checkedHighlights = Object.fromEntries(kept.slice(-HIGHLIGHT_VERSIONS));
      else delete this.state.checkedHighlights;
    }
    await this.opts.history.load();
    if (this.state.downloaded && !existsSync(this.state.downloaded.path)) delete this.state.downloaded;
    // "Updated to X" means nothing once another version runs (after a rollback, for one).
    if (this.state.notice?.kind === 'updated' && this.state.notice.to !== this.opts.version) this.state.notice = null;
  }

  /** Records how the last switch went, then starts the background checks. Call once the server listens. */
  start(): void {
    void this.reconcile().catch((error) => this.opts.log.warn('update', `start-up check failed: ${(error as Error).message}`));
    // What the last check found is not kept across restarts: the first tick asks GitHub again
    // whatever the interval, so a known or new version is back in the title bar right away.
    this.timers.push(setTimeout(() => void this.tick(true), this.opts.startupDelayMs ?? 90_000));
    this.timers.push(setInterval(() => void this.tick(), this.opts.tickMs ?? 5 * MIN));
    for (const t of this.timers) t.unref?.();
    this.unsubscribe =
      this.opts.subscribe?.((next, prev) => {
        if (next.channel !== prev.channel) {
          // Another channel: what was found for the old one no longer applies.
          this.candidate = null;
          if (this.phase === 'available' || this.phase === 'up-to-date') this.phase = 'idle';
          if (this.state.feed) void this.check(false);
        } else if (next.autoCheck && !prev.autoCheck) void this.tick();
      }) ?? null;
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.unsubscribe?.();
    this.abort?.abort();
  }

  // ── status ─────────────────────────────────────────────────────────────

  private get pluginDir(): string | null {
    return this.opts.adapter.getInstallPath();
  }

  private get applyBlocked(): UpdateStatus['applyBlocked'] {
    if (!this.opts.repo) return 'no-repo';
    if (this.opts.adapter.info.support === 'unsupported') return 'unsupported';
    if (!this.pluginDir || !this.opts.hubDir) return 'dev';
    return undefined;
  }

  private release(c: Candidate): UpdateRelease {
    const blocker = !c.asset ? 'no-package' : !c.checksums ? 'no-checksum' : this.opts.publicKey && !c.signature ? 'no-signature' : undefined;
    return {
      version: c.release.version,
      tag: c.release.tag,
      name: c.release.name,
      notes: c.release.notes,
      publishedAt: c.release.publishedAt,
      url: c.release.htmlUrl,
      channel: c.channel,
      importance: c.importance,
      size: c.asset?.size ?? null,
      asset: c.asset?.name ?? null,
      checksum: !!c.checksums,
      signed: !!c.signature,
      installable: !blocker,
      ...(blocker ? { blocker } : {}),
      ...(this.state.failed.includes(c.release.version) ? { failedBefore: true } : {}),
    };
  }

  status(): UpdateStatus {
    const s = this.opts.settings();
    const now = this.now().getTime();
    const snooze = this.state.snooze && Date.parse(this.state.snooze.until) > now ? this.state.snooze : null;
    const pointer = this.opts.hubDir ? readPointer(this.opts.hubDir) : null;
    const last = this.state.lastCheckAt ? Date.parse(this.state.lastCheckAt) : 0;
    const next = s.autoCheck && this.opts.repo ? Math.max(last + s.intervalHours * 3_600_000, this.state.backoffUntil ?? 0, now) : null;
    const blocked = this.applyBlocked;
    return {
      current: this.opts.version,
      repo: this.opts.repo,
      canApply: !blocked,
      ...(blocked ? { applyBlocked: blocked } : {}),
      channel: s.channel,
      phase: this.phase,
      lastCheckAt: this.state.lastCheckAt ?? null,
      lastCheckError: this.state.lastCheckError ?? null,
      nextCheckAt: next ? new Date(next).toISOString() : null,
      available: this.candidate ? this.release(this.candidate) : null,
      progress: this.progress,
      steps: this.steps.map((st) => ({ ...st })),
      ready: this.ready,
      restartTo: this.restartTo,
      error: this.error,
      snoozed: snooze,
      skipped: [...this.state.skipped],
      notice: this.state.notice ?? null,
      signing: !!this.opts.publicKey,
      platform: this.opts.adapter.info,
      // The version before the last update, kept on disk until the next update has proven itself.
      rollbackTo:
        pointer?.state === 'ok' && pointer.version === this.opts.version && pointer.previous && pointer.previous !== LEGACY && hasSlot(this.opts.hubDir!, pointer.previous) ? pointer.previous : null,
    };
  }

  /**
   * What Antigravity's window shows: a version installed and waiting for a restart; else one being
   * installed; else the version found, unless the user put it off or skipped it; else, for a little
   * while after a switch, the version now running. Cheap: the window asks every few seconds.
   */
  forWindow(): NativeUpdate | null {
    const current = this.opts.version;
    if (this.ready) {
      const version = this.ready.version;
      const restarting = this.restartTo === version || this.phase === 'reloading';
      const c = this.candidate?.release.version === version ? this.candidate : null;
      return {
        version,
        current,
        state: restarting ? 'updating' : 'ready',
        installable: true,
        ...(restarting ? { stage: 'restart' as const, progress: 1 } : {}),
        ...(c ? this.aboutRelease(c) : this.aboutVersion(version)),
      };
    }
    const c = this.candidate;
    if (c) {
      const version = c.release.version;
      const updating = this.jobMode === 'full' || this.phase === 'reloading' || this.restartTo === version;
      if (!updating) {
        const snooze = this.state.snooze;
        if (snooze?.version === version && Date.parse(snooze.until) > this.now().getTime()) return null;
        if (this.state.skipped.includes(version)) return null;
      }
      const p = this.progress;
      const stage = updating ? this.windowStage() : undefined;
      return {
        version,
        current,
        state: updating ? 'updating' : 'available',
        installable: !this.applyBlocked && this.release(c).installable && !this.state.failed.includes(version),
        ...(updating && p?.total ? { progress: Math.min(1, p.bytes / p.total) } : {}),
        ...(stage ? { stage } : {}),
        ...(stage === 'download' && p?.eta != null && Number.isFinite(p.eta) ? { eta: Math.max(0, Math.round(p.eta)) } : {}),
        ...(!updating && this.phase === 'failed' && this.error ? { error: this.error.message, errorCode: this.error.code } : {}),
        ...this.aboutRelease(c),
      };
    }
    const n = this.state.notice;
    if (n?.kind === 'updated' && n.to === current && this.now().getTime() - Date.parse(n.at) < JUST_UPDATED_MS) {
      return { version: current, current, state: 'updated', installable: false, ...this.aboutVersion(current) };
    }
    return null;
  }

  /** The step of an update under way, as the title bar names it. */
  private windowStage(): NonNullable<NativeUpdate['stage']> {
    switch (this.phase) {
      case 'verifying':
      case 'downloaded':
        return 'verify';
      case 'backing-up':
      case 'applying':
      case 'validating':
        return 'install';
      case 'ready':
      case 'reloading':
        return 'restart';
      default:
        return 'download';
    }
  }

  /** What the title bar shows about a release besides its number. */
  private aboutRelease(c: Candidate): Partial<NativeUpdate> {
    const r = c.release;
    const notes = this.highlights(r);
    return {
      channel: c.channel,
      importance: c.importance,
      ...(c.asset ? { size: c.asset.size } : {}),
      // Signed and checked against the key built into this copy before anything is installed.
      signed: !!c.signature && !!this.opts.publicKey,
      ...(r.publishedAt ? { publishedAt: r.publishedAt } : {}),
      ...(notes.total ? { notes: notes.items, noteCount: notes.total } : {}),
    };
  }

  /** The same for a version known only from the cached release list, such as the one just installed. */
  private aboutVersion(version: string): Partial<NativeUpdate> {
    const r = this.state.feed?.releases?.find((x) => x.version === version);
    if (!r) return {};
    const notes = this.highlights(r);
    return { ...(r.publishedAt ? { publishedAt: r.publishedAt } : {}), ...(notes.total ? { notes: notes.items, noteCount: notes.total } : {}) };
  }

  /**
   * Release notes read once per version and language: the window asks every two seconds.
   * In another language than English, the entries' leads in it come from the release's
   * release.json (read and checked in the background); until then, or when the release has
   * none that checks out, the notes stay as written.
   */
  private highlights(r: ReleaseInfo): ReturnType<typeof noteHighlights> {
    const lang = this.opts.language?.() ?? 'en';
    const translated = lang === 'en' ? undefined : this.state.checkedHighlights?.[r.version];
    if (lang !== 'en' && !translated) this.loadHighlights(r);
    const leads = translated?.[lang];
    const key = `${r.version}|${leads ? lang : 'en'}`;
    if (this.notesCache?.key === key) return this.notesCache.notes;
    const notes = noteHighlights(r.notes, 3, leads);
    this.notesCache = { key, notes };
    return notes;
  }

  /**
   * Reads a release's release.json once per run and keeps the leads it brings in other languages,
   * but only when the file is the one the release's checksum list names, and that list passes
   * the same signature rule as installing (signed with the built-in key, when there is one).
   */
  private loadHighlights(r: ReleaseInfo): void {
    if (this.highlightsAsked.has(r.version)) return;
    this.highlightsAsked.add(r.version);
    const find = (name: string) => r.assets.find((a) => a.name === name) ?? null;
    const asset = find(RELEASE_META);
    const sums = find(CHECKSUMS_FILE);
    const sig = find(SIGNATURE_FILE);
    if (!asset || asset.size > SMALL_FILE || !sums || (this.opts.publicKey && !sig)) return;
    void (async () => {
      const dir = await mkdtemp(join(tmpdir(), 'zerog-release-'));
      try {
        const listed = (await this.checkedSums(sums, sig, dir)).get(RELEASE_META);
        if (!listed) throw new Error(`${CHECKSUMS_FILE} does not list it`);
        const data = await this.fetchSmall(asset.url, dir, RELEASE_META);
        if (sha256(data) !== listed) throw new Error(`it does not match ${CHECKSUMS_FILE}`);
        const meta = ReleaseMeta.safeParse(JSON.parse(data.toString('utf8')));
        const leads = meta.success && meta.data.version === r.version ? cleanHighlights(meta.data.highlights) : null;
        if (!leads) return;
        const others = Object.entries(this.state.checkedHighlights ?? {}).filter(([v]) => v !== r.version);
        this.state.checkedHighlights = Object.fromEntries([...others.slice(-(HIGHLIGHT_VERSIONS - 1)), [r.version, leads]]);
        await this.save();
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    })().catch((error) => this.opts.log.debug('update', `${RELEASE_META} of ${r.version} not used: ${(error as Error).message}`));
  }

  history(limit?: number): UpdateHistoryEntry[] {
    return this.opts.history.list(limit);
  }

  private async save(): Promise<void> {
    const { feed, ...rest } = this.state;
    // The cached release list keeps only what a 304 answer needs to stand in for.
    await writeFileAtomic(this.stateFile, JSON.stringify({ ...rest, ...(feed ? { feed } : {}) }, null, 2)).catch((error) =>
      this.opts.log.warn('update', `state not saved: ${(error as Error).message}`),
    );
  }

  private fail(code: UpdateErrorCode, message: string, step?: UpdateStepId, rolledBack = false): UpdateErrorInfo {
    this.error = { code, message, at: this.now().toISOString(), ...(step ? { step } : {}), ...(rolledBack ? { rolledBack } : {}) };
    return this.error;
  }

  // ── checking ───────────────────────────────────────────────────────────

  private async tick(startup = false): Promise<void> {
    const s = this.opts.settings();
    if (!s.autoCheck || !this.opts.repo || this.checking || BUSY.includes(this.phase)) return;
    const now = this.now().getTime();
    if (this.state.backoffUntil && now < this.state.backoffUntil) return;
    const last = this.state.lastCheckAt ? Date.parse(this.state.lastCheckAt) : 0;
    if (!startup && now - last < s.intervalHours * 3_600_000) return;
    await this.check(false);
  }

  /** Asks GitHub for releases (or the cache, when nothing changed) and works out what is new. */
  check(manual: boolean): Promise<UpdateStatus> {
    if (!this.opts.repo) {
      this.fail('not_found', 'this build has no update source');
      return Promise.resolve(this.status());
    }
    if (BUSY.includes(this.phase)) return Promise.resolve(this.status());
    this.checking ??= this.runCheck(manual).finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  private async runCheck(manual: boolean): Promise<UpdateStatus> {
    const before = this.phase;
    this.phase = 'checking';
    const s = this.opts.settings();
    const info = this.opts.adapter.info;
    try {
      const result = await fetchReleases(
        { repo: this.opts.repo!, ...(this.opts.fetchImpl ? { fetchImpl: this.opts.fetchImpl } : {}), ...(this.opts.apiBase ? { apiBase: this.opts.apiBase } : {}) },
        this.state.feed,
      );
      this.state.feed = result.cache;
      this.state.lastCheckAt = this.now().toISOString();
      this.state.lastCheckError = null;
      this.state.failures = 0;
      delete this.state.backoffUntil;
      this.candidate = selectUpdate(result.releases, { current: this.opts.version, channel: s.channel, platform: info.platform as NodeJS.Platform, arch: info.arch, skipped: manual ? [] : this.state.skipped });
      if (this.state.downloaded && this.state.downloaded.version !== this.candidate?.release.version) {
        await rm(this.state.downloaded.path, { force: true }).catch(() => {});
        delete this.state.downloaded;
      }
      this.phase = this.ready ? 'ready' : !this.candidate ? 'up-to-date' : this.state.downloaded ? 'downloaded' : 'available';
      if (this.candidate) {
        this.opts.log.info('update', `ZeroG ${this.candidate.release.version} is available (${this.candidate.channel})${result.notModified ? ' [cached]' : ''}`);
        this.announce();
        this.background();
      } else if (manual) this.opts.log.info('update', `up to date (${this.opts.version}, ${s.channel})`);
    } catch (error) {
      const code = errorCode(error);
      this.state.failures++;
      const retryAt = error instanceof FeedError ? error.retryAt : undefined;
      // Quietly try again later: 5, 10, 20… minutes, at most six hours (or when GitHub says).
      this.state.backoffUntil = retryAt ?? this.now().getTime() + Math.min(5 * MIN * 2 ** (this.state.failures - 1), 360 * MIN);
      this.state.lastCheckError = { code, message: (error as Error).message, at: this.now().toISOString() };
      this.phase = before === 'checking' ? 'idle' : this.candidate ? 'available' : before === 'up-to-date' ? 'up-to-date' : 'idle';
      this.opts.log[manual ? 'info' : 'debug']('update', `check failed (${code}): ${(error as Error).message}`);
    }
    await this.save();
    return this.status();
  }

  /** One system notification per new version, unless the user snoozed or skipped it. */
  private announce(): void {
    const c = this.candidate;
    if (!c || this.state.notified.includes(c.release.version)) return;
    const snooze = this.state.snooze;
    if (snooze?.version === c.release.version && Date.parse(snooze.until) > this.now().getTime()) return;
    this.state.notified = [...this.state.notified, c.release.version].slice(-20);
    try {
      this.opts.onAvailable?.(this.release(c));
    } catch {
      // notifications are best effort
    }
  }

  /** Background download (and install, when allowed) according to the update settings. */
  private background(): void {
    const s = this.opts.settings();
    const c = this.candidate;
    if (!c || s.notifyBeforeDownload || this.applyBlocked || !this.release(c).installable || this.job) return;
    // A version that already had to be rolled back is installed only when the user asks again.
    if (this.state.failed.includes(c.release.version)) return;
    if (this.state.downloaded?.version === c.release.version && !s.autoApply) return;
    this.job = this.pipeline(c, s.autoApply ? 'full' : 'download').finally(() => {
      this.job = null;
    });
  }

  // ── installing ─────────────────────────────────────────────────────────

  /**
   * Download, verify, back up, install. With `restart` (the user's "update now"), the ZeroG service
   * then restarts into the new version by itself; without it the restart waits for reload().
   */
  startUpdate(opts: { restart?: boolean } = {}): UpdateStatus {
    const c = this.candidate;
    if (this.job || BUSY.includes(this.phase)) return this.status();
    if (!c) {
      this.fail('not_found', 'no update is available');
      return this.status();
    }
    const blocked = this.applyBlocked;
    if (blocked) {
      this.fail('unsupported', blocked === 'dev' ? 'this copy of ZeroG is not an installed plugin and cannot update itself' : 'updates cannot be installed here');
      return this.status();
    }
    const version = c.release.version;
    if (opts.restart) this.restartTo = version;
    let restarting = false;
    this.job = this.pipeline(c, 'full')
      .then(async () => {
        if (opts.restart && this.phase === 'ready' && this.ready?.version === version) restarting = (await this.reload()).ok;
      })
      .finally(() => {
        this.job = null;
        // A restart ends this process; when there was none, the panel stops waiting for one.
        if (!restarting) this.restartTo = null;
      });
    return this.status();
  }

  /**
   * "Update now" from Antigravity's window or the panel: an installed version is switched to at once,
   * anything else is installed first. Either way the ZeroG service restarts by itself.
   */
  async updateNow(): Promise<UpdateStatus> {
    if (this.ready && this.phase === 'ready' && !this.job) {
      this.restartTo = this.ready.version;
      let ok = false;
      try {
        ok = (await this.reload()).ok;
      } finally {
        if (!ok) this.restartTo = null;
      }
      return this.status();
    }
    return this.startUpdate({ restart: true });
  }

  /** "Later" from Antigravity's window: the same as the panel's, a day without reminders of this version. */
  later(version: string): UpdateStatus {
    return this.snooze(version, 24);
  }

  cancel(): UpdateStatus {
    if (this.phase === 'downloading' || this.phase === 'verifying') this.abort?.abort();
    return this.status();
  }

  private setStep(id: UpdateStepId, state: UpdateStep['state']): void {
    const step = this.steps.find((s) => s.id === id);
    if (step) step.state = state;
  }

  /** A small release file (checksum list, signature, release.json): the bytes as published. */
  private async fetchSmall(url: string, dir: string, name: string, signal?: AbortSignal): Promise<Buffer> {
    const dest = join(dir, name);
    await download({ url, dest, maxBytes: SMALL_FILE, ...(this.opts.fetchImpl ? { fetchImpl: this.opts.fetchImpl } : {}), ...(signal ? { signal } : {}), allowLoopback: !!this.opts.allowLoopback });
    return readFile(dest);
  }

  /**
   * A release's checksum list, once it can be trusted: a build that carries a signing key needs
   * the list's Ed25519 signature to verify with that key; a build without one takes the list as
   * it is (SHA-256 only, as the panel says). Throws StepError('signature') otherwise.
   */
  private async checkedSums(sums: ReleaseAsset, sig: ReleaseAsset | null, dir: string, signal?: AbortSignal): Promise<Map<string, string>> {
    const list = await this.fetchSmall(sums.url, dir, sums.name, signal);
    if (this.opts.publicKey) {
      const signature = sig ? (await this.fetchSmall(sig.url, dir, sig.name, signal)).toString('utf8') : null;
      if (!signature || !verifySignature(list, signature, this.opts.publicKey)) throw new StepError('signature', 'the release signature does not match the ZeroG signing key');
    }
    return parseChecksums(list.toString('utf8'));
  }

  private async pipeline(c: Candidate, mode: 'full' | 'download'): Promise<void> {
    const version = c.release.version;
    const started = this.now();
    const id = `${started.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`;
    const entry: UpdateHistoryEntry = { id, at: started.toISOString(), from: this.opts.version, to: version, channel: c.channel, source: 'github', result: 'pending', checksum: 'skipped', signature: this.opts.publicKey ? 'failed' : 'unsigned', rolledBack: false };
    this.error = null;
    this.steps = STEPS.map((sid) => ({ id: sid, state: 'pending' }));
    this.abort = new AbortController();
    this.jobMode = mode;
    let current: UpdateStepId = 'prepare';
    const reuse = this.state.downloaded?.version === version ? this.state.downloaded : undefined;
    try {
      // 1. Prepare: the right package for this system, room on disk.
      this.phase = 'downloading';
      this.setStep('prepare', 'active');
      const rel = this.release(c);
      if (!rel.installable || !c.asset || !c.checksums) {
        throw new StepError(rel.blocker === 'no-package' ? 'unsupported' : 'checksum', rel.blocker === 'no-package' ? `release ${version} has no package for ${this.opts.adapter.info.label}` : `release ${version} publishes no ${rel.blocker === 'no-signature' ? 'signature' : 'SHA-256 checksums'}; it will not be installed`);
      }
      if (!isNewer(version, this.opts.version)) throw new StepError('downgrade', `${version} is not newer than ${this.opts.version}`);
      const dir = join(this.opts.adapter.getUpdatePath(), version);
      await mkdir(dir, { recursive: true });
      const free = await this.opts.adapter.freeBytes(dir);
      if (free !== null && free < c.asset.size * 2 + 8 * 1024 * 1024) throw new StepError('disk_space', `not enough free disk space for the download (${Math.round(free / 1048576)} MiB free)`);
      await this.cleanDownloads(version);
      this.setStep('prepare', 'done');

      // 2. The checksum list and its signature first: a release whose signature does not hold, or
      //    whose list does not name this package, is refused before the package is downloaded.
      current = 'download';
      this.setStep('download', 'active');
      const expected = (await this.checkedSums(c.checksums, c.signature, dir, this.abort.signal)).get(c.asset.name);
      if (this.opts.publicKey) entry.signature = 'ok';
      if (!expected) throw new StepError('checksum', `${c.checksums.name} lists no checksum for ${c.asset.name}`);
      const dest = join(dir, c.asset.name);
      if (reuse && existsSync(reuse.path)) {
        this.progress = { bytes: reuse.bytes, total: reuse.bytes, speed: 0, eta: 0 };
      } else {
        this.progress = { bytes: 0, total: c.asset.size, speed: 0, eta: null };
        await download({
          url: c.asset.url,
          dest,
          expectedSize: c.asset.size,
          signal: this.abort.signal,
          ...(this.opts.fetchImpl ? { fetchImpl: this.opts.fetchImpl } : {}),
          allowLoopback: !!this.opts.allowLoopback,
          onProgress: (p) => {
            this.progress = p;
          },
        });
      }
      entry.bytes = c.asset.size;
      this.setStep('download', 'done');

      // 3. Verify, from one read of the package: its SHA-256 against the signed list, then every
      //    file in it against the build manifest. Both checks see the same bytes, so the file
      //    cannot be swapped between the check and its use.
      current = 'verify';
      this.phase = 'verifying';
      this.setStep('verify', 'active');
      const zip = await readFile(dest);
      const actual = sha256(zip);
      if (actual !== expected) {
        entry.checksum = 'failed';
        await rm(dest, { force: true });
        throw new StepError('checksum', `SHA-256 mismatch for ${c.asset.name}: the download is damaged or was altered, and was deleted`);
      }
      entry.checksum = 'ok';
      const pkg = readPluginPackage(zip);
      if (pkg.version !== version) throw new StepError('bad_package', `the package contains version ${pkg.version}, the release says ${version}`);
      this.state.downloaded = { version, path: dest, sha256: actual, bytes: c.asset.size, signature: this.opts.publicKey ? 'ok' : 'unsigned' };
      this.setStep('verify', 'done');
      this.progress = null;

      if (mode === 'download') {
        this.phase = 'downloaded';
        this.opts.log.info('update', `ZeroG ${version} downloaded and verified; waiting to be installed`);
        await this.save();
        return;
      }

      // 4. Back up and install as a new slot; the running version is not touched.
      await this.opts.history.add(entry);
      current = 'backup';
      this.phase = 'backing-up';
      this.setStep('backup', 'active');
      const result = await applyPackage({
        pluginDir: this.pluginDir!,
        pkg,
        updateId: id,
        dataDir: this.opts.adapter.getDataPath(),
        backupRoot: this.opts.adapter.getBackupPath(),
        diskFree: (d) => this.opts.adapter.freeBytes(d),
        log: (m) => this.opts.log.info('update', m),
        onStage: (stage) => {
          if (stage === 'apply') {
            this.setStep('backup', 'done');
            current = 'apply';
            this.phase = 'applying';
            this.setStep('apply', 'active');
          }
        },
      });
      this.setStep('apply', 'done');

      // 5. Validate what was written, before anything restarts.
      current = 'validate';
      this.phase = 'validating';
      this.setStep('validate', 'active');
      const bad = await verifySlot(this.pluginDir!, version);
      if (bad.length) {
        rollbackSlot(this.pluginDir!, 'validation_failed', this.opts.adapter.getDataPath(), this.now());
        throw new StepError('validation', `the installed files do not match the package (${bad.slice(0, 3).join(', ')})`, true);
      }
      this.setStep('validate', 'done');
      this.ready = { version };
      this.phase = 'ready';
      delete this.state.downloaded;
      // Installed and backed up: the downloaded package is no longer needed.
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      this.opts.log.info('update', `ZeroG ${version} installed next to ${this.opts.version} (backup: ${result.pluginBackup}); restart the ZeroG service to switch`);
      await this.save();
    } catch (error) {
      const aborted = error instanceof DownloadError && error.code === 'aborted';
      const code = errorCode(error);
      this.setStep(current, 'failed');
      this.progress = null;
      if (aborted) {
        this.phase = 'available';
        this.error = null;
        this.steps = [];
        entry.result = 'cancelled';
      } else {
        const rolledBack = error instanceof StepError && error.rolledBack;
        this.fail(code, (error as Error).message, current, rolledBack);
        this.phase = 'failed';
        entry.result = rolledBack ? 'rolled-back' : 'failed';
        entry.rolledBack = rolledBack;
        entry.error = `${code}: ${(error as Error).message}`.slice(0, 500);
        this.opts.log.warn('update', `update to ${version} failed at ${current}: ${(error as Error).message}`);
      }
      entry.finishedAt = this.now().toISOString();
      if (mode === 'full' || !aborted) {
        if (this.opts.history.get(id)) await this.opts.history.patch(id, entry);
        else await this.opts.history.add(entry);
      }
      await this.save();
    } finally {
      this.abort = null;
      this.jobMode = null;
    }
  }

  /** Downloads of other versions are not kept. */
  private async cleanDownloads(keep: string): Promise<void> {
    const root = this.opts.adapter.getUpdatePath();
    for (const name of await readdir(root).catch(() => [] as string[])) {
      if (name !== keep) await rm(join(root, name), { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Restarts the ZeroG service so the switched version starts (Antigravity keeps running). */
  async reload(): Promise<RestartResult> {
    const pending = this.opts.hubDir ? readPointer(this.opts.hubDir) : null;
    if (this.phase !== 'ready' && !(pending?.state === 'pending' && pending.version !== this.opts.version)) {
      return { via: 'none', ok: false, error: 'nothing to restart for' };
    }
    this.phase = 'reloading';
    this.opts.log.info('update', 'restarting the ZeroG service to finish the update');
    const r = await this.opts.adapter.restartService();
    if (!r.ok) {
      this.phase = this.ready ? 'ready' : 'idle';
      this.fail('restart', r.error ?? 'the ZeroG service could not be restarted');
    }
    return r;
  }

  snooze(version: string, hours: number): UpdateStatus {
    const h = Math.min(Math.max(hours, 1), 24 * 30);
    this.state.snooze = { version, until: new Date(this.now().getTime() + h * 3_600_000).toISOString() };
    void this.save();
    return this.status();
  }

  skip(version: string): UpdateStatus {
    if (!this.state.skipped.includes(version)) this.state.skipped = [...this.state.skipped, version].slice(-20);
    if (this.candidate?.release.version === version) {
      this.candidate = null;
      if (this.phase === 'available' || this.phase === 'downloaded') this.phase = 'up-to-date';
    }
    void this.save();
    return this.status();
  }

  acknowledge(id: string): UpdateStatus {
    if (this.state.notice?.id === id) this.state.notice = null;
    if (this.error && this.phase === 'failed') {
      this.error = null;
      this.steps = [];
      this.phase = this.candidate ? 'available' : 'idle';
    }
    void this.save();
    return this.status();
  }

  /**
   * A version the user went back from by hand is skipped: not offered in the title bar again, and
   * never installed by itself in the background (which would undo the rollback at the next start),
   * until a newer one appears. A check by hand still lists it.
   */
  private skipLeft(version: string): void {
    if (!this.state.skipped.includes(version)) this.state.skipped = [...this.state.skipped, version].slice(-20);
  }

  /** Goes back to the version that ran before the last update, then restarts the ZeroG service. */
  async rollback(): Promise<UpdateStatus> {
    const target = this.status().rollbackTo;
    if (!target || !this.pluginDir || BUSY.includes(this.phase)) return this.status();
    this.phase = 'rolling-back';
    const id = `${this.now().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`;
    // A rollback by hand may come days after the update: the data stays as it is now (settings,
    // prompts and the like changed since), since the stores read what they know field by field.
    // Only an update that failed is undone with its data copy.
    const pointer = rollbackSlot(this.pluginDir, 'manual', undefined, this.now());
    if (!pointer) {
      this.phase = 'idle';
      this.fail('internal', 'there is no previous version to go back to');
      return this.status();
    }
    await this.opts.history.add({ id, at: this.now().toISOString(), from: this.opts.version, to: pointer.version, channel: this.opts.settings().channel, source: 'rollback', result: 'pending', checksum: 'skipped', signature: 'unsigned', rolledBack: true });
    this.state.handled = [...this.state.handled, ...(pointer.rolledBack?.updateId ? [pointer.rolledBack.updateId] : [])];
    this.state.notice = null;
    this.skipLeft(this.opts.version);
    await this.save();
    this.opts.log.info('update', `rolling back to ${pointer.version} on request`);
    await this.opts.adapter.restartService();
    return this.status();
  }

  // ── after a start ──────────────────────────────────────────────────────

  /**
   * What the last switch came to: a pending version that started and passes its own checks is
   * kept; one that does not is undone. A version the loader went back to records why.
   */
  async reconcile(): Promise<void> {
    const hub = this.opts.hubDir;
    const now = this.now();
    // Attempts that never finished (ZeroG stopped mid-way) are failures.
    const switching = hub ? readPointer(hub)?.updateId : undefined;
    for (const e of this.opts.history.list()) {
      if (e.result === 'pending' && e.source !== 'rollback' && switching !== e.id) {
        await this.opts.history.patch(e.id, { result: 'failed', error: 'interrupted: ZeroG stopped before the update finished', finishedAt: now.toISOString() });
      }
      if (e.result === 'pending' && e.source === 'rollback' && e.to === this.opts.version) {
        await this.opts.history.patch(e.id, { result: 'success', finishedAt: now.toISOString() });
      }
    }
    if (!hub) return;
    const pointer = readPointer(hub);
    if (!pointer) return;
    const rb = pointer.rolledBack;
    const rbKey = rb ? (rb.updateId ?? `${rb.from}>${rb.to}@${rb.at}`) : null;
    if (rb && rbKey && !this.state.handled.includes(rbKey) && rb.to === this.opts.version) {
      this.state.handled = [...this.state.handled, rbKey].slice(-50);
      const reason = rb.reason === 'start_failed' ? 'start_failed' : rb.reason;
      if (rb.updateId && this.opts.history.get(rb.updateId)) {
        await this.opts.history.patch(rb.updateId, { result: 'rolled-back', rolledBack: true, error: reason, finishedAt: now.toISOString() });
      } else if (rb.reason !== 'manual') {
        await this.opts.history.add({ id: rbKey.replace(/[^\w.-]/g, '_'), at: rb.at, from: rb.from, to: rb.to, channel: this.opts.settings().channel, source: 'installer', result: 'rolled-back', checksum: 'skipped', signature: 'unsigned', rolledBack: true, error: reason });
      }
      // Back by hand: the installer's `--rollback` (the panel's own rollback skipped it already).
      if (rb.reason === 'manual') this.skipLeft(rb.from);
      else {
        if (!this.state.failed.includes(rb.from)) this.state.failed = [...this.state.failed, rb.from].slice(-20);
        this.state.notice = { id: `rb-${rbKey}`, kind: 'rolled-back', from: rb.from, to: rb.to, at: rb.at, reason };
        this.fail('start_failed', `ZeroG ${rb.from} did not start correctly (${reason}); ${rb.to} was restored`, undefined, true);
        this.phase = 'failed';
      }
      await this.save();
    }
    if (pointer.state === 'pending' && pointer.version === this.opts.version) {
      // Let the server settle, then check it answers and its files are intact.
      await new Promise((r) => setTimeout(r, this.opts.settleMs ?? 3000).unref?.());
      let problem: string | null = null;
      try {
        await this.opts.selfCheck?.();
        const pluginDir = this.pluginDir;
        const bad = pluginDir ? await verifySlot(pluginDir, this.opts.version) : [];
        if (bad.length) problem = `files do not match the build manifest: ${bad.slice(0, 3).join(', ')}`;
      } catch (error) {
        problem = (error as Error).message;
      }
      if (problem && this.opts.settings().autoRollback && this.pluginDir) {
        this.opts.log.warn('update', `ZeroG ${this.opts.version} failed its start-up check (${problem}); going back`);
        if (pointer.updateId) await this.opts.history.patch(pointer.updateId, { error: `validation: ${problem}` });
        rollbackSlot(this.pluginDir, 'validation_failed', this.opts.adapter.getDataPath(), now);
        await this.opts.adapter.restartService();
        return;
      }
      markHealthy(hub, this.opts.version, now);
      const key = pointer.updateId ?? `install-${pointer.appliedAt ?? now.toISOString()}`;
      if (pointer.updateId && this.opts.history.get(pointer.updateId)) {
        await this.opts.history.patch(pointer.updateId, { result: 'success', finishedAt: now.toISOString(), ...(problem ? { error: `validation: ${problem}` } : {}) });
      } else {
        const from = pointer.previous === LEGACY ? 'pre-0.4' : (pointer.previous ?? '?');
        await this.opts.history.add({ id: key.replace(/[^\w.-]/g, '_'), at: pointer.appliedAt ?? now.toISOString(), from, to: this.opts.version, channel: this.opts.settings().channel, source: 'installer', result: 'success', checksum: 'ok', signature: 'unsigned', rolledBack: false, finishedAt: now.toISOString() });
      }
      this.state.notice = { id: `up-${key}`, kind: 'updated', from: pointer.previous === LEGACY ? '' : (pointer.previous ?? ''), to: this.opts.version, at: now.toISOString() };
      if (problem) this.fail('validation', problem);
      this.opts.log.info('update', `now running ZeroG ${this.opts.version}${pointer.previous ? ` (was ${pointer.previous})` : ''}`);
      await this.save();
    }
    // The running version has proven itself: the version before it stays as the way back (until
    // the next update proves itself); older versions and leftovers are removed.
    const fresh = readPointer(hub);
    if (fresh?.state === 'ok' && fresh.version === this.opts.version) {
      const removed = retireOlder(hub, this.opts.version);
      if (removed.length) this.opts.log.info('update', `removed older versions and leftovers: ${removed.join(', ')}`);
    }
  }
}
