import { LOCALES, type Locale, type NativeAction, type NativeBrief, type NativeLaunchInfo, type NativeMissesResponse, type NativeShortcutsResponse, type NativeStatus, type SessionSummary, type SystemNotifyTestResponse } from '../shared/api.js';
import { HttpError, type Handler, type Reply } from '../server/http.js';
import type { Logger } from '../server/logger.js';
import { revealInFolder } from '../server/reveal.js';
import type { ActionLog } from '../server/store/actions.js';
import { isSessionId } from '../host/paths.js';
import type { NativeBridge } from './bridge.js';
import { CUSTOM_DICT_LIMITS, DictionaryParseError, type CustomDictionary } from './custom-dict.js';
import { DEBUG_FLAG, findAntigravityExe, lastRelaunch, relaunchEnhanced, type LaunchShortcuts, type RelaunchOptions } from './launch.js';

export interface NativeRouteDeps {
  bridge: NativeBridge;
  shortcuts: LaunchShortcuts;
  stateDir: string;
  actions: ActionLog<NativeAction>;
  sessions: () => Promise<SessionSummary[]>;
  log: Logger;
  env?: NodeJS.ProcessEnv;
  /** The user's custom-i18n.json; its routes answer 404 without it. */
  custom?: CustomDictionary;
  /** Shows a file in the file manager (tests replace it). */
  reveal?: (path: string) => Promise<'ok' | 'missing'>;
  /** Extra launch args/env from the global proxy settings. */
  relaunchOpts?: () => RelaunchOptions;
}

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });

function manualCommand(exe: string | null, opts?: RelaunchOptions): string {
  const extra = (opts?.extraArgs ?? []).filter((a) => a !== DEBUG_FLAG);
  const flags = [DEBUG_FLAG, ...extra].join(' ');
  const http1 = !!opts?.extraEnv?.GODEBUG?.includes('http2client=0');
  if (process.platform === 'win32') return `${http1 ? 'set GODEBUG=http2client=0 && ' : ''}"${exe ?? 'Antigravity.exe'}" ${flags}`;
  if (process.platform === 'darwin') return `${http1 ? 'GODEBUG=http2client=0 ' : ''}open -a ${exe ? `"${exe}"` : 'Antigravity'} --args ${flags}`;
  return `${http1 ? 'GODEBUG=http2client=0 ' : ''}${exe ?? 'antigravity'} ${flags}`;
}

export function registerNativeRoutes(routes: Map<string, Handler>, deps: NativeRouteDeps): void {
  const { bridge, shortcuts, stateDir, actions, log } = deps;

  const launchSupported = () => process.platform === 'win32' || process.platform === 'darwin' || process.platform === 'linux';

  async function launchInfo(): Promise<NativeLaunchInfo> {
    const exe = await findAntigravityExe(deps.env);
    let list: NativeLaunchInfo['shortcuts'] = [];
    let shortcutsError: string | null = null;
    if (shortcuts.supported) {
      try {
        const managed = new Set((await shortcuts.managed()).map((m) => m.path.toLowerCase()));
        list = (await shortcuts.list()).map((s) => ({ path: s.path, kind: s.kind, enhanced: s.enhanced, managed: managed.has(s.path.toLowerCase()) }));
      } catch (error) {
        shortcutsError = (error as Error).message;
      }
    }
    return {
      supported: launchSupported(),
      exe,
      shortcuts: list,
      shortcutsError,
      lastRelaunch: await lastRelaunch(stateDir),
      manualCommand: manualCommand(exe, deps.relaunchOpts?.()),
    };
  }

  async function status(): Promise<NativeStatus> {
    const [base, launch] = await Promise.all([bridge.status(), launchInfo()]);
    return { ...base, launch };
  }

  routes.set('GET /api/native', async () => json(await status()));

  // What the restart banner and a conversation's page poll: no shortcut scan, no relaunch log. Inside
  // Antigravity its executable is this very process; a server started on its own (development) asks
  // the process list for it, at most once a minute.
  routes.set('GET /api/native/brief', async () => {
    const [base, exe] = await Promise.all([bridge.status(), findAntigravityExe(deps.env)]);
    const data: NativeBrief = { ...base, launch: { supported: launchSupported(), exe } };
    return json(data);
  });

  // ── Custom dictionary (custom-i18n.json) ──
  const dictionary = (): CustomDictionary => {
    if (!deps.custom) throw new HttpError(404, 'The custom dictionary is not available in this server', 'unavailable');
    return deps.custom;
  };
  const localeOf = (v: unknown): Locale => {
    if (typeof v !== 'string' || !(LOCALES as readonly string[]).includes(v)) throw new HttpError(400, 'lang must be a ZeroG language', 'bad_param');
    return v as Locale;
  };
  const noteOf = (v: unknown) => (typeof v === 'string' ? v.slice(0, 600) : '');

  routes.set('GET /api/native/dictionary', async () => json(dictionary().info()));

  routes.set('POST /api/native/dictionary/reload', async () => {
    const d = dictionary();
    await d.load(true);
    return json(d.info());
  });

  // Creates an empty dictionary for one language; an existing file is never replaced.
  routes.set('POST /api/native/dictionary/create', async ({ body }) => {
    const input = (await body()) as { lang?: unknown; note?: unknown } | undefined;
    const d = dictionary();
    const result = await d.create(localeOf(input?.lang), noteOf(input?.note));
    return json({ result, info: d.info() });
  });

  routes.set('POST /api/native/dictionary/reveal', async () => {
    const d = dictionary();
    const show = deps.reveal ?? ((path: string) => revealInFolder(path));
    return json({ result: await show(d.info().exists ? d.path : d.dir) });
  });

  // Lists texts with empty translations for the user to fill in (backs up and rewrites the file).
  routes.set('POST /api/native/dictionary/blanks', async ({ body }) => {
    const input = (await body()) as { lang?: unknown; sources?: unknown; note?: unknown; confirm?: unknown } | undefined;
    if (input?.confirm !== true) throw new HttpError(400, 'Adding to the dictionary rewrites the file and needs confirm: true', 'confirm_required');
    const lang = localeOf(input.lang);
    const sources = input.sources;
    if (!Array.isArray(sources) || !sources.length || sources.length > 500 || sources.some((s) => typeof s !== 'string' || !s.trim() || s.length > CUSTOM_DICT_LIMITS.key)) {
      throw new HttpError(400, 'sources must be 1–500 non-empty texts', 'bad_param');
    }
    const d = dictionary();
    try {
      const added = await d.addBlanks(lang, sources as string[], noteOf(input.note));
      return json({ added, info: d.info() });
    } catch (error) {
      if (error instanceof DictionaryParseError) throw new HttpError(409, 'The dictionary file has a mistake; fix it first so nothing of yours is overwritten', 'dictionary_invalid');
      throw error;
    }
  });

  // Untranslated texts the windows noted while collecting, minus those the dictionary already lists.
  routes.set('GET /api/native/misses', async () => {
    const language = bridge.language();
    const collecting = bridge.collecting();
    const misses = collecting ? (await bridge.misses()).filter((m) => !deps.custom?.has(language, m)) : [];
    const data: NativeMissesResponse = { collecting, language, misses };
    return json(data);
  });

  routes.set('GET /api/native/actions', async () => json({ actions: await actions.list(30) }));

  // The ZeroG UI waits here for "open in ZeroG" requests from Antigravity's window.
  routes.set('GET /api/native/navigate', async ({ url }) => {
    const after = Number(url.searchParams.get('after') ?? '0');
    if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'after must be a sequence number', 'bad_param');
    const wait = Math.min(25_000, Math.max(0, Number(url.searchParams.get('wait') ?? '25000') || 0));
    return json(await bridge.nextNavigation(after, wait));
  });

  // Shows a conversation in Antigravity's window (enhanced mode only).
  routes.set('POST /api/native/open', async ({ body }) => {
    const input = (await body()) as { id?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !isSessionId(input.id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    const result = await bridge.openConversation(input.id);
    if (!result.opened) throw new HttpError(409, 'ZeroG is not attached to an Antigravity window; start Antigravity in enhanced mode', 'no_window');
    return json(result);
  });

  // A sample system notification, shown even while Antigravity is in front.
  routes.set('POST /api/native/notify-test', async () => {
    const data: SystemNotifyTestResponse = { result: await bridge.notify([{ kind: 'test' }], true) };
    return json(data);
  });

  routes.set('POST /api/native/relaunch', async ({ body }) => {
    const input = (await body()) as { confirm?: unknown; allowRunning?: unknown } | undefined;
    if (input?.confirm !== true) throw new HttpError(400, 'relaunching Antigravity needs confirm: true', 'confirm_required');
    if (process.platform !== 'win32' && process.platform !== 'darwin' && process.platform !== 'linux') throw new HttpError(501, 'relaunch is only available on Windows, macOS and Linux; start Antigravity with the shown command instead', 'unsupported');
    const exe = await findAntigravityExe(deps.env);
    if (!exe) throw new HttpError(404, 'Antigravity was not found', 'no_exe');
    // Quitting interrupts running agents; the UI must have shown them first.
    const running = (await deps.sessions().catch(() => [])).filter((s) => s.running).length;
    if (running > 0 && input.allowRunning !== true) throw new HttpError(409, `${running} task(s) are running`, 'tasks_running');
    try {
      await relaunchEnhanced(exe, stateDir, process.platform, deps.relaunchOpts?.());
    } catch (error) {
      await actions.record({ action: 'relaunch', ok: false, detail: (error as Error).message.slice(0, 200) });
      throw new HttpError(500, (error as Error).message, 'relaunch_failed');
    }
    await actions.record({ action: 'relaunch', ok: true, detail: running ? `${running} running task(s) confirmed` : undefined });
    log.info('native', 'relaunching Antigravity in enhanced mode');
    return json({ started: true }, 202);
  });

  routes.set('POST /api/native/shortcuts', async ({ body }) => {
    const input = (await body()) as { action?: unknown; confirm?: unknown } | undefined;
    if (input?.action !== 'apply' && input?.action !== 'restore') throw new HttpError(400, "action must be 'apply' or 'restore'", 'bad_param');
    if (input.confirm !== true) throw new HttpError(400, 'changing shortcuts needs confirm: true', 'confirm_required');
    if (!shortcuts.supported) throw new HttpError(501, 'enhanced-mode shortcuts are not available on this system', 'unsupported');
    const kind = input.action === 'apply' ? 'shortcuts-apply' : 'shortcuts-restore';
    let results;
    try {
      results = input.action === 'apply' ? await shortcuts.apply() : await shortcuts.restore();
    } catch (error) {
      await actions.record({ action: kind, ok: false, detail: (error as Error).message.slice(0, 200) });
      throw new HttpError(500, (error as Error).message, 'shortcuts_failed');
    }
    const changed = results.filter((r) => r.changed).length;
    const failed = results.filter((r) => !r.ok).length;
    const firstError = results.find((r) => !r.ok)?.error;
    await actions.record({ action: kind, ok: failed === 0, detail: `${changed} changed, ${failed} failed${firstError ? `: ${firstError}` : ''}`.slice(0, 200) });
    log.info('native', `${kind}: ${changed} changed, ${failed} failed`);
    const data: NativeShortcutsResponse = { results, status: await status() };
    return json(data);
  });
}
