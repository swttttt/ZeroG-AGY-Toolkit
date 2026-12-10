import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { HOST_SERVICE } from '../host/contract.js';
import type { SessionSummary, Settings, SshRemoteHostStatus, SshRemotePullResult, SshSettingsSyncResult } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import type { Logger } from './logger.js';
import { readJson, writeFileAtomic } from './store/atomic.js';
import { defaultSsh, parseTarget, runProcess, sshArgs, sshAvailable, sshEnv, SshSyncError, type ProcessRunner } from './ssh-sync.js';
import type { RemoteUsage } from './usage-share.js';

/**
 * Zero-install SSH remote sessions, usage aggregation, and cross-device settings sync.
 *
 * Connects to any SSH host using the same hardened BatchMode / no-forwarding flags as
 * ssh-sync.ts. Never requires installing ZeroG on the remote host and never transmits
 * remote CSRF tokens or OAuth credentials back over SSH: the remote probe reads the
 * local Antigravity language server (if running) or local transcripts/CLI logs on the
 * remote machine and prints sanitized marker lines, one per conversation and one per call
 * (`ZEROG-REMOTE-HEAD`, `-SESSION`, `-RECORD`, `-END`), so a long history is never one line
 * too long to read, and output cut short still gives every conversation before the cut.
 */

/** The one-line answer of probes before 0.6.7, still understood. */
const REMOTE_PREFIX = 'ZEROG-REMOTE ';
const HEAD_PREFIX = 'ZEROG-REMOTE-HEAD ';
const SESSION_PREFIX = 'ZEROG-REMOTE-SESSION ';
const RECORD_PREFIX = 'ZEROG-REMOTE-RECORD ';
const END_PREFIX = 'ZEROG-REMOTE-END ';
const SETTINGS_PREFIX = 'ZEROG-SETTINGS ';
const DEFAULT_TIMEOUT_MS = 35_000;
/** A pull's output: about 250 bytes a call, so some 130 000 calls. */
const PULL_OUTPUT_MAX = 32 * 1024 * 1024;
const MAX_RECORDS = 500_000;

export interface CachedRemoteSnapshot {
  version: 1;
  host: string;
  os: string;
  source: 'rpc' | 'disk';
  fetchedAt: string;
  sessions: Array<{ id: string; title: string; workspace: string; status: string; running: boolean; stepCount: number; modifiedAt?: string }>;
  records: GenerationRecord[];
}

/**
 * Read-only remote probe script run via `ssh ... sh -s`.
 * Uses python3 (present on almost every Linux/macOS SSH server) to:
 * 1) Query local Antigravity language server on 127.0.0.1 if daemon JSON exists (CSRF token stays remote).
 *    Each call is dated by its own step in brain/<id>/.system_generated/logs/transcript.jsonl, the
 *    file the local usage page reads too; a call whose step has no time there is left undated.
 * 2) Otherwise list the conversations in ~/.gemini/antigravity/brain (titles from annotations).
 * The 80 most recently changed conversations are read, newest first. Prints a head line, then
 * per conversation a SESSION line followed by its RECORD lines, then an END line with the counts.
 */
export const REMOTE_INSPECT_SCRIPT = String.raw`# ZeroG-AGY-Toolkit: zero-install read-only SSH usage & session probe.
export LC_ALL=C
zg_os=$(uname -s 2>/dev/null || echo unknown)
if command -v python3 >/dev/null 2>&1; then
python3 - "$zg_os" "${HOST_SERVICE}" <<'PYEOF'
import json, os, re, sys, glob, time, urllib.request, ssl

os_name = sys.argv[1] if len(sys.argv) > 1 else "unknown"
rpc_svc = sys.argv[2] if len(sys.argv) > 2 else ""
home = os.path.expanduser("~")
app_dir = os.path.join(home, ".gemini", "antigravity")
safe_id = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
sessions = []
records = {}
source = "disk"

def emit(kind, obj):
    sys.stdout.write("ZEROG-REMOTE-" + kind + " " + json.dumps(obj, separators=(",", ":")) + "\n")

def post_rpc(port, csrf, method, payload, https=False):
    scheme = "https" if https else "http"
    url = f"{scheme}://127.0.0.1:{port}/{rpc_svc}/{method}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", "X-Codeium-Csrf-Token": csrf})
    ctx = ssl._create_unverified_context() if https else None
    with urllib.request.urlopen(req, timeout=4, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))

def step_times(cid):
    # step_index -> created_at, as the local usage page dates calls
    times = {}
    if not safe_id.match(cid):
        return times
    path = os.path.join(app_dir, "brain", cid, ".system_generated", "logs", "transcript.jsonl")
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"created_at"' not in line:
                    continue
                try:
                    st = json.loads(line)
                except Exception:
                    continue
                idx = st.get("step_index")
                at = st.get("created_at")
                if isinstance(idx, int) and isinstance(at, str):
                    times[idx] = at
    except Exception:
        pass
    return times

def changed_at(s):
    return str(s.get("lastModifiedTime") or s.get("createdTime") or "")

# 1. Try live local Antigravity daemon on remote host (CSRF never leaves remote machine)
daemon_dir = os.path.join(app_dir, "daemon")
for dfile in sorted(glob.glob(os.path.join(daemon_dir, "*.json")), key=os.path.getmtime, reverse=True)[:4]:
    try:
        info = json.load(open(dfile, "r", encoding="utf-8"))
        csrf = info.get("csrfToken") or info.get("csrf_token") or ""
        http_port = info.get("httpPort") or info.get("http_port") or info.get("extensionServerPort")
        https_port = info.get("httpsPort") or info.get("https_port")
        if not csrf or not (http_port or https_port):
            continue
        use_https = not http_port
        port = int(http_port or https_port)
        traj = post_rpc(port, csrf, "GetAllCascadeTrajectories", {}, https=use_https)
        summaries = traj.get("trajectorySummaries") or {}
        source = "rpc"
        newest = sorted(((cid, s or {}) for cid, s in summaries.items()), key=lambda kv: changed_at(kv[1]), reverse=True)[:80]
        for cid, s in newest:
            ws_list = s.get("workspaces") or []
            ws = ""
            if ws_list and isinstance(ws_list[0], dict):
                uri = ws_list[0].get("workspaceFolderAbsoluteUri") or ""
                ws = os.path.basename(uri.rstrip("/"))
            ann = s.get("annotations") or {}
            title = (ann.get("title") or s.get("summary") or cid[:8])[:200]
            status = str(s.get("status") or "IDLE")
            sessions.append({
                "id": cid,
                "title": title,
                "workspace": ws[:200],
                "status": status,
                "running": "RUNNING" in status.upper() or "WAITING" in status.upper(),
                "stepCount": int(s.get("stepCount") or 0),
                "modifiedAt": changed_at(s),
            })
            calls = []
            records[cid] = calls
            try:
                gm = post_rpc(port, csrf, "GetCascadeTrajectoryGeneratorMetadata", {"cascadeId": cid}, https=use_https)
                items = gm.get("generatorMetadata") or []
                times = step_times(cid) if items else {}
                for idx, item in enumerate(items):
                    cm = item.get("chatModel") or {}
                    u = cm.get("usage")
                    if not isinstance(u, dict):
                        continue
                    inp = int(u.get("inputTokens") or 0)
                    cr = int(u.get("cacheReadTokens") or 0)
                    out = int(u.get("outputTokens") or 0)
                    th = int(u.get("thinkingOutputTokens") or 0)
                    if inp + cr + out + th <= 0:
                        continue
                    steps = item.get("stepIndices") or [-1]
                    step = int(steps[0]) if steps else -1
                    cwm = ((cm.get("chatStartMetadata") or {}).get("contextWindowMetadata") or {})
                    call = {
                        "sessionId": cid,
                        "ordinal": idx,
                        "stepIndex": step,
                        "model": cm.get("responseModel") or u.get("model") or "unknown",
                        "modelLabel": cm.get("modelDisplayName") or "",
                        "input": inp,
                        "cacheRead": cr,
                        "output": out,
                        "thinking": th,
                        "contextUsed": int(cwm.get("estimatedTokensUsed") or 0),
                        "contextMax": int(cwm.get("maxContextTokens") or 0),
                        "checkpointIndex": int((cm.get("chatStartMetadata") or {}).get("checkpointIndex", -1)),
                        "retries": max(0, len(cm.get("retryInfos") or []) - 1),
                    }
                    # Undated when its step has no time: the usage page then uses the conversation's
                    # change time, as it does for such a call on this computer.
                    if times.get(step):
                        call["time"] = times[step]
                    calls.append(call)
            except Exception:
                pass
        break
    except Exception:
        continue

# 2. Fallback to disk annotations & transcripts when no daemon is running
if not sessions:
    brain_dir = os.path.join(app_dir, "brain")
    ann_dir = os.path.join(app_dir, "annotations")
    if os.path.isdir(brain_dir):
        found = []
        for cid in os.listdir(brain_dir):
            bpath = os.path.join(brain_dir, cid)
            if os.path.isdir(bpath):
                try:
                    found.append((os.path.getmtime(bpath), cid))
                except Exception:
                    pass
        for mtime_s, cid in sorted(found, reverse=True)[:80]:
            title = cid[:8]
            ann_file = os.path.join(ann_dir, f"{cid}.json")
            if os.path.isfile(ann_file):
                try:
                    a = json.load(open(ann_file, "r", encoding="utf-8"))
                    title = (a.get("title") or title)[:200]
                except Exception:
                    pass
            mtime = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(mtime_s))
            sessions.append({"id": cid, "title": title, "workspace": "", "status": "remote", "running": False, "stepCount": 0, "modifiedAt": mtime})

emit("HEAD", {"v": 2, "ok": True, "os": os_name, "source": source, "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
total = 0
for s in sessions:
    emit("SESSION", s)
    for r in records.get(s["id"], []):
        emit("RECORD", r)
        total += 1
emit("END", {"sessions": len(sessions), "records": total})
PYEOF
else
  printf 'ZEROG-REMOTE-HEAD {"v":2,"ok":false,"os":"%s","error":"python3_missing"}\n' "$zg_os"
fi
`;

/** POSIX sh script for pushing or pulling ZeroG's exported settings file over SSH (~/.zerog/synced-settings.json). */
export const REMOTE_SETTINGS_SCRIPT = String.raw`# ZeroG-AGY-Toolkit: cross-device settings sync over SSH (read by sh -s from stdin).
export LC_ALL=C
zg_file="$HOME/.zerog/synced-settings.json"
zerog_decode() {
  for zg_d in "base64 -d" "base64 -D" "openssl base64 -d"; do
    if [ "$(printf 'WkVST0c=\n' | $zg_d 2>/dev/null)" = ZEROG ]; then $zg_d; return $?; fi
  done
  return 1
}
zerog_encode() {
  if command -v base64 >/dev/null 2>&1; then base64 | tr -d '\r\n'; return 0; fi
  if command -v openssl >/dev/null 2>&1; then openssl base64 -A; return 0; fi
  return 1
}
zerog_settings_run() {
  if [ "$ZEROG_SETTINGS_OP" = "push" ]; then
    mkdir -p "$HOME/.zerog" && chmod 700 "$HOME/.zerog" 2>/dev/null || true
    zg_tmp="$zg_file.tmp.$$"
    if printf '%s\n' "$ZEROG_SETTINGS_B64" | zerog_decode > "$zg_tmp" && chmod 600 "$zg_tmp" 2>/dev/null && mv -f "$zg_tmp" "$zg_file"; then
      printf 'ZEROG-SETTINGS {"ok":true,"op":"push","path":"%s"}\n' "$zg_file"
    else
      rm -f "$zg_tmp" 2>/dev/null || true
      printf 'ZEROG-SETTINGS {"ok":false,"op":"push","error":"write_failed"}\n'
    fi
  elif [ "$ZEROG_SETTINGS_OP" = "pull" ]; then
    if [ ! -f "$zg_file" ]; then
      printf 'ZEROG-SETTINGS {"ok":false,"op":"pull","error":"not_found"}\n'
      return 0
    fi
    zg_b64=$(zerog_encode < "$zg_file" 2>/dev/null)
    if [ -n "$zg_b64" ]; then
      printf 'ZEROG-SETTINGS {"ok":true,"op":"pull","data":"%s"}\n' "$zg_b64"
    else
      printf 'ZEROG-SETTINGS {"ok":false,"op":"pull","error":"encode_failed"}\n'
    fi
  fi
}
`;

export interface SshRemoteOptions {
  dataDir: string;
  log: Logger;
  home?: string;
  ssh?: string;
  run?: ProcessRunner;
  timeoutMs?: number;
}

function hostKey(host: string): string {
  return createHash('sha256').update(host).digest('hex').slice(0, 12);
}

type RemoteSession = CachedRemoteSnapshot['sessions'][number];

export interface RemoteProbe {
  ok: boolean;
  os?: string;
  source?: 'rpc' | 'disk';
  fetchedAt?: string;
  error?: string;
  sessions: RemoteSession[];
  records: GenerationRecord[];
  /** The output stopped before its end line: the conversation it stopped in was left out. */
  truncated: boolean;
}

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

function toSession(v: unknown): RemoteSession | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const id = str(s.id, 128);
  if (!id) return null;
  const modifiedAt = str(s.modifiedAt, 64);
  return {
    id,
    title: str(s.title) || id.slice(0, 8),
    workspace: str(s.workspace),
    status: str(s.status, 64),
    running: s.running === true,
    stepCount: count(s.stepCount),
    ...(modifiedAt ? { modifiedAt } : {}),
  };
}

function toRecord(v: unknown, sessionId: string): GenerationRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (r.sessionId !== sessionId) return null;
  const time = str(r.time, 64);
  const label = str(r.modelLabel);
  return {
    sessionId,
    ordinal: count(r.ordinal),
    stepIndex: typeof r.stepIndex === 'number' && Number.isInteger(r.stepIndex) ? r.stepIndex : -1,
    // Only a time the remote read from the call's own step; an empty one would hide the conversation's.
    ...(time && !Number.isNaN(Date.parse(time)) ? { time } : {}),
    model: str(r.model) || 'unknown',
    ...(label ? { modelLabel: label } : {}),
    input: count(r.input),
    cacheRead: count(r.cacheRead),
    output: count(r.output),
    thinking: count(r.thinking),
    contextUsed: count(r.contextUsed),
    contextMax: count(r.contextMax),
    checkpointIndex: typeof r.checkpointIndex === 'number' && Number.isInteger(r.checkpointIndex) ? r.checkpointIndex : -1,
    retries: count(r.retries),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Reads the probe's answer: a head line, then each conversation followed by its calls, then an
 * end line with the counts. Without the end line (the output was cut short or the remote stopped)
 * the last conversation may be missing calls, so it is left out rather than shown with too few.
 * Still reads the single `ZEROG-REMOTE {json}` line of the probe before 0.6.7.
 */
export function parseRemoteProbe(stdout: string): RemoteProbe | null {
  const lines = stdout.split(/\r?\n/);
  const headLine = lines.find((l) => l.startsWith(HEAD_PREFIX));
  if (headLine === undefined) {
    const legacy = extractMarkerJson<Omit<RemoteProbe, 'sessions' | 'records' | 'truncated'> & { sessions?: unknown; records?: unknown }>(stdout, REMOTE_PREFIX);
    if (!legacy) return null;
    const sessions = Array.isArray(legacy.sessions) ? legacy.sessions.map(toSession).filter((s): s is RemoteSession => s !== null) : [];
    const ids = new Set(sessions.map((s) => s.id));
    const records = Array.isArray(legacy.records)
      ? legacy.records.map((r) => (r && typeof r === 'object' && ids.has((r as GenerationRecord).sessionId) ? toRecord(r, (r as GenerationRecord).sessionId) : null)).filter((r): r is GenerationRecord => r !== null)
      : [];
    return { ok: legacy.ok === true, os: legacy.os, source: legacy.source, fetchedAt: legacy.fetchedAt, error: legacy.error, sessions, records, truncated: false };
  }
  const head = parseJson(headLine.slice(HEAD_PREFIX.length)) as { ok?: unknown; os?: unknown; source?: unknown; fetchedAt?: unknown; error?: unknown } | undefined;
  if (!head || typeof head !== 'object') return null;
  const sessions: RemoteSession[] = [];
  const records: GenerationRecord[] = [];
  let current: RemoteSession | null = null;
  let currentFrom = 0;
  let ended = false;
  for (const line of lines) {
    if (line.startsWith(SESSION_PREFIX)) {
      current = toSession(parseJson(line.slice(SESSION_PREFIX.length)));
      currentFrom = records.length;
      if (current) sessions.push(current);
    } else if (line.startsWith(RECORD_PREFIX)) {
      if (!current || records.length >= MAX_RECORDS) continue;
      const r = toRecord(parseJson(line.slice(RECORD_PREFIX.length)), current.id);
      if (r) records.push(r);
    } else if (line.startsWith(END_PREFIX)) {
      ended = true;
      break;
    }
  }
  const truncated = head.ok === true && !ended;
  if (truncated && current && sessions.at(-1) === current) {
    sessions.pop();
    records.length = currentFrom;
  }
  return {
    ok: head.ok === true,
    os: str(head.os, 64) || undefined,
    source: head.source === 'rpc' ? 'rpc' : head.source === 'disk' ? 'disk' : undefined,
    fetchedAt: str(head.fetchedAt, 64) || undefined,
    error: str(head.error) || undefined,
    sessions,
    records,
    truncated,
  };
}

function extractMarkerJson<T>(stdout: string, prefix: string): T | null {
  for (const line of stdout.split(/\r?\n/).reverse()) {
    if (!line.startsWith(prefix)) continue;
    try {
      return JSON.parse(line.slice(prefix.length)) as T;
    } catch {
      return null;
    }
  }
  return null;
}

export class SshRemoteService {
  private readonly dir: string;
  private readonly ssh: string;
  private readonly run: ProcessRunner;
  private readonly timeoutMs: number;
  private readonly snapshots = new Map<string, { key: string; snap: CachedRemoteSnapshot | null }>();

  constructor(private readonly opts: SshRemoteOptions) {
    this.dir = join(opts.dataDir, 'ssh-remote');
    this.ssh = opts.ssh ?? defaultSsh();
    this.run = opts.run ?? runProcess;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  available(): boolean {
    return sshAvailable(this.ssh);
  }

  private cacheFile(host: string): string {
    return join(this.dir, `${hostKey(host)}.json`);
  }

  /** Pulls sessions and usage from an SSH host without installing ZeroG on the remote host. */
  async pullHost(host: string): Promise<SshRemotePullResult> {
    const target = parseTarget(host);
    if (!target) throw new SshSyncError('bad_host', 'Invalid SSH host target');
    const res = await this.run(this.ssh, sshArgs(target), { input: REMOTE_INSPECT_SCRIPT, timeoutMs: this.timeoutMs, env: sshEnv(), maxOutput: PULL_OUTPUT_MAX });
    if (res.error === 'ENOENT') throw new SshSyncError('no_ssh', 'ssh client not found');
    if (res.timedOut) throw new SshSyncError('timeout', `SSH pull timed out for ${target.label}`);

    const parsed = parseRemoteProbe(res.stdout);
    if (!parsed || !parsed.ok) {
      const msg = parsed?.error ?? (res.stderr.trim().split('\n')[0] || `SSH exited with code ${res.code}`);
      throw new SshSyncError('remote', msg.slice(0, 200));
    }

    const snap: CachedRemoteSnapshot = {
      version: 1,
      host: target.label,
      os: parsed.os ?? 'unknown',
      source: parsed.source === 'rpc' ? 'rpc' : 'disk',
      fetchedAt: parsed.fetchedAt ?? new Date().toISOString(),
      sessions: parsed.sessions,
      records: parsed.records,
    };
    await mkdir(this.dir, { recursive: true });
    await writeFileAtomic(this.cacheFile(target.label), JSON.stringify(snap));
    if (parsed.truncated) this.opts.log.warn('ssh-remote', `output from ${target.label} stopped before its end${res.truncated ? ' (too large)' : ''}; the conversation it stopped in was left out`);
    this.opts.log.info('ssh-remote', `pulled ${snap.sessions.length} sessions, ${snap.records.length} calls from ${target.label} (${snap.source})`);
    return {
      ok: true,
      host: snap.host,
      os: snap.os,
      source: snap.source,
      fetchedAt: snap.fetchedAt,
      sessions: snap.sessions.length,
      records: snap.records.length,
      ...(parsed.truncated ? { truncated: true } : {}),
    };
  }

  /**
   * A pulled snapshot, read again only when its file changed (size and change time): the usage
   * page asks for every host's on each refresh, and a large history is megabytes of JSON.
   */
  private async readSnapshotFile(file: string): Promise<CachedRemoteSnapshot | null> {
    const st = await stat(file).catch(() => null);
    if (!st) {
      this.snapshots.delete(file);
      return null;
    }
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = this.snapshots.get(file);
    if (hit?.key === key) return hit.snap;
    const raw = (await readJson(file).catch(() => undefined)) as CachedRemoteSnapshot | undefined;
    const snap = raw && raw.version === 1 && typeof raw.host === 'string' && Array.isArray(raw.sessions) && Array.isArray(raw.records) ? raw : null;
    this.snapshots.set(file, { key, snap });
    return snap;
  }

  async cachedSnapshot(host: string): Promise<CachedRemoteSnapshot | null> {
    const target = parseTarget(host);
    if (!target) return null;
    const raw = await this.readSnapshotFile(this.cacheFile(target.label));
    return raw && raw.host === target.label ? raw : null;
  }

  /**
   * Changes whenever a configured host's snapshot does (pulled again, removed), from the files'
   * sizes and change times alone, so a caller can keep what it built from remoteUsage() until then.
   */
  async signature(configuredHosts: readonly string[]): Promise<string> {
    const parts: string[] = [];
    for (const host of configuredHosts) {
      const target = parseTarget(host);
      if (!target) continue;
      const st = await stat(this.cacheFile(target.label)).catch(() => null);
      parts.push(`${hostKey(host)}=${st ? `${st.mtimeMs}:${st.size}` : '-'}`);
    }
    return parts.join(',');
  }

  async listCached(configuredHosts: readonly string[]): Promise<SshRemoteHostStatus[]> {
    const out: SshRemoteHostStatus[] = [];
    const seen = new Set<string>();
    for (const h of configuredHosts) {
      if (seen.has(h)) continue;
      seen.add(h);
      const snap = await this.cachedSnapshot(h);
      out.push({
        host: h,
        configured: true,
        ...(snap ? { os: snap.os, source: snap.source, fetchedAt: snap.fetchedAt, sessions: snap.sessions.length, records: snap.records.length } : { sessions: 0, records: 0 }),
      });
    }
    const files = await readdir(this.dir).catch(() => []);
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const snap = await this.readSnapshotFile(join(this.dir, f));
      if (!snap || seen.has(snap.host)) continue;
      seen.add(snap.host);
      out.push({
        host: snap.host,
        configured: false,
        os: snap.os,
        source: snap.source,
        fetchedAt: snap.fetchedAt,
        sessions: snap.sessions.length,
        records: snap.records.length,
      });
    }
    return out;
  }

  /** Deletes what was pulled from a host; false when there was nothing to delete. */
  async removeCache(host: string): Promise<boolean> {
    const target = parseTarget(host);
    if (!target) return false;
    try {
      await rm(this.cacheFile(target.label));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  /** Converts cached SSH snapshots into RemoteUsage merged into the unified Usage dashboard. */
  async remoteUsage(configuredHosts: readonly string[], local: readonly SessionSummary[]): Promise<RemoteUsage> {
    const names = new Map<string, string>();
    const records: GenerationRecord[] = [];
    const sessions: SessionSummary[] = [];
    if (!configuredHosts.length) return { records, sessions, names };

    const seenSessions = new Set(local.map((s) => s.id));
    for (const host of configuredHosts) {
      const snap = await this.cachedSnapshot(host);
      if (!snap) continue;
      const devId = `ssh:${hostKey(host)}`;
      names.set(devId, `${host} (SSH)`);
      const owned = new Set<string>();
      for (const s of snap.sessions) {
        if (seenSessions.has(s.id)) continue;
        seenSessions.add(s.id);
        owned.add(s.id);
        sessions.push({
          id: s.id,
          title: s.title,
          status: s.status || 'remote',
          running: false,
          stepCount: s.stepCount,
          workspaces: s.workspace ? [s.workspace] : [host],
          ...(s.modifiedAt ? { modifiedAt: s.modifiedAt } : {}),
        });
      }
      for (const r of snap.records) {
        if (!owned.has(r.sessionId)) continue;
        records.push({ ...r, device: devId });
      }
    }
    return { records, sessions, names };
  }

  /** Pushes sanitized exported settings JSON to ~/.zerog/synced-settings.json on an SSH host. */
  async pushSettings(host: string, exportedFile: { format: string; version: number; exportedAt: string; app: string; settings: Partial<Settings> }): Promise<SshSettingsSyncResult> {
    const target = parseTarget(host);
    if (!target) throw new SshSyncError('bad_host', 'Invalid SSH host target');
    const b64 = Buffer.from(JSON.stringify(exportedFile, null, 2), 'utf8').toString('base64');
    const input = `${REMOTE_SETTINGS_SCRIPT}\nZEROG_SETTINGS_OP=push\nZEROG_SETTINGS_B64='${b64}'\nzerog_settings_run\n`;
    const res = await this.run(this.ssh, sshArgs(target), { input, timeoutMs: this.timeoutMs, env: sshEnv() });
    if (res.error === 'ENOENT') throw new SshSyncError('no_ssh', 'ssh client not found');
    if (res.timedOut) throw new SshSyncError('timeout', `SSH settings push timed out for ${target.label}`);
    const parsed = extractMarkerJson<{ ok?: boolean; path?: string; error?: string }>(res.stdout, SETTINGS_PREFIX);
    if (!parsed?.ok) throw new SshSyncError('remote', parsed?.error ?? (res.stderr.trim().split('\n')[0] || 'settings push failed'));
    this.opts.log.info('ssh-remote', `pushed settings to ${target.label}`);
    return { ok: true, host: target.label, op: 'push', path: parsed.path };
  }

  /** Pulls ~/.zerog/synced-settings.json from an SSH host for preview/import via planImport(). */
  async pullSettings(host: string): Promise<unknown> {
    const target = parseTarget(host);
    if (!target) throw new SshSyncError('bad_host', 'Invalid SSH host target');
    const input = `${REMOTE_SETTINGS_SCRIPT}\nZEROG_SETTINGS_OP=pull\nzerog_settings_run\n`;
    const res = await this.run(this.ssh, sshArgs(target), { input, timeoutMs: this.timeoutMs, env: sshEnv() });
    if (res.error === 'ENOENT') throw new SshSyncError('no_ssh', 'ssh client not found');
    if (res.timedOut) throw new SshSyncError('timeout', `SSH settings pull timed out for ${target.label}`);
    const parsed = extractMarkerJson<{ ok?: boolean; data?: string; error?: string }>(res.stdout, SETTINGS_PREFIX);
    if (!parsed?.ok || !parsed.data) throw new SshSyncError(parsed?.error === 'not_found' ? 'no_backup' : 'remote', parsed?.error ?? 'settings pull failed');
    return JSON.parse(Buffer.from(parsed.data, 'base64').toString('utf8')) as unknown;
  }
}
