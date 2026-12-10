import { homedir } from 'node:os';
import { rpcHealth } from '../../host/ls-client.js';
import type { DiagnosticCheck, DiagnosticsResponse, WindowPerf } from '../../shared/api.js';
import { hostVersionOf } from '../../shared/host-anchors.js';
import { HttpError } from '../http.js';
import { ProcessMeter } from '../perf.js';
import { json } from '../route-util.js';
import { CompatLog } from '../store/compat.js';
import type { RouteContext } from './types.js';

/** Replaces the user's home folder (both slash styles, any case) with "~". */
export function scrubHome(text: string, home = homedir()): string {
  if (!home || home.length < 4) return text;
  const forward = home.replace(/\\/g, '/');
  // Raw, forward-slashed and JSON-escaped (doubled backslashes) spellings.
  const variants = new Set([home, forward, JSON.stringify(home).slice(1, -1)]);
  let out = text;
  // Only whole folder names: C:\Users\Ann must not eat the start of C:\Users\Anna.
  for (const v of [...variants].sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(`${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\\\/"'\\s]|$)`, 'gi'), '~');
  return out;
}

/** Diagnostics, the host check and the bug-report export. */
export function registerDiagnosticsRoutes({ deps, routes }: RouteContext): void {
  const { adapter, settings, log } = deps;
  const compat = deps.compat ?? new CompatLog(null);
  const meter = deps.meter ?? new ProcessMeter();

  const diagnostics = async (): Promise<DiagnosticsResponse> => {
    const checks: DiagnosticCheck[] = [];
    const time = async (id: string, fn: () => Promise<unknown>) => {
      const started = Date.now();
      try {
        const value = await fn();
        checks.push({ id, ok: true, ms: Date.now() - started, ...(Array.isArray(value) ? { count: value.length } : {}) });
      } catch (error) {
        checks.push({ id, ok: false, ms: Date.now() - started, detail: (error as Error).message.slice(0, 200) });
      }
    };
    await time('connection', async () => {
      const c = await adapter.connection();
      if (!c.connected) throw new Error(c.error ?? 'not connected');
      return c;
    });
    for (const [id, probe] of Object.entries(adapter.probes())) await time(id, probe);
    const native = deps.native ? await deps.native.bridge.status().catch(() => null) : null;
    // The window says which version it is; without one, the language server's page does.
    const windowVersion = hostVersionOf(native?.endpoint.browser);
    const hostVersion = windowVersion ?? (deps.hostWatch ? await deps.hostWatch.version() : null);
    // Windows report what they have seen so far, including anything from before the message channel was up.
    if (windowVersion) for (const w of native?.windows ?? []) if (w.enhance?.anchors?.length) compat.seen(windowVersion, w.enhance.anchors);
    const windows: WindowPerf[] = (native?.windows ?? [])
      .filter((w) => w.enhance)
      .map((w) => {
        const e = w.enhance!;
        return {
          path: w.path,
          renders: e.renders,
          avgMs: e.renders ? Math.round((e.busyMs / e.renders) * 100) / 100 : 0,
          maxMs: Math.round(e.maxMs * 10) / 10,
          nodes: e.nodes ?? 0,
          errors: e.errors,
          tripped: e.tripped,
          uptimeSec: Math.max(0, Math.round((Date.now() - e.startedAt) / 1000)),
          fxFrames: e.fx?.frames ?? 0,
          fxAvgMs: e.fx?.frames ? Math.round((e.fx.ms / e.fx.frames) * 1000) / 1000 : 0,
        };
      });
    return {
      checks,
      logs: log.recent(120),
      generatedAt: new Date().toISOString(),
      compat: compat.report(hostVersion, rpcHealth.list(), windowVersion !== null),
      perf: { server: meter.report(), windows },
    };
  };

  routes.set('GET /api/diagnostics', async () => json(await diagnostics()));

  // Runs the host check on the running Antigravity version now (it changes nothing there).
  routes.set('POST /api/compat/check', async () => {
    if (!deps.hostWatch) throw new HttpError(501, 'the host check is not available here', 'unsupported');
    if (!(await deps.hostWatch.check())) throw new HttpError(503, 'Antigravity is not answering', 'host_unavailable');
    return json(await diagnostics());
  });

  // One file to attach to a bug report. No conversation text, prompts, account
  // names or credentials: logs are already redacted, and the user's home folder
  // is replaced with "~" so paths do not carry their Windows user name.
  routes.set('GET /api/diagnostics/export', async () => {
    const d = await diagnostics();
    const native = deps.native ? await deps.native.bridge.status().catch(() => null) : null;
    const s = settings.get();
    const conn = await adapter.connection();
    const bundle = {
      kind: 'zerog-diagnostics',
      v: 1,
      generatedAt: d.generatedAt,
      privacy: 'No conversation content, prompts, account names, e-mail addresses or credentials. Paths under the home folder are shown as ~.',
      zerog: { version: deps.version, mode: adapter.mode, startedAt: deps.startedAt, platform: process.platform, arch: process.arch, node: process.version },
      host: { connected: conn.connected, source: conn.source ?? null, lsVersion: conn.lsVersion ?? null, error: conn.error ?? null },
      native: native
        ? {
            safeMode: native.safeMode,
            active: native.active,
            endpoint: { state: native.endpoint.state, browser: native.endpoint.browser },
            enhance: native.enhance.enabled,
            translate: native.translate.enabled,
            windows: native.windows.map((w) => ({ path: w.path, attachedAt: w.attachedAt, error: w.error, enhance: w.enhance, translate: w.stats })),
            lastError: native.lastError,
          }
        : null,
      settings: {
        language: s.language,
        languageFollowsSystem: s.languageFollowsSystem,
        theme: s.theme,
        motion: s.motion,
        currency: s.currency,
        taskNotify: s.taskNotify,
        systemNotify: s.systemNotify,
        sessionIndex: s.sessionIndex,
        nativeTranslate: s.nativeTranslate,
        nativeUi: s.nativeUi,
      },
      checks: d.checks,
      compat: d.compat,
      perf: d.perf,
      logs: d.logs,
    };
    const day = d.generatedAt.slice(0, 10);
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `zerog-diagnostics-${day}.json`, data: scrubHome(JSON.stringify(bundle, null, 2)) };
  });
}
