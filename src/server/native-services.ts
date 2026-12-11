import { spawn } from 'node:child_process';
import { previewLocalFile } from '../core/file-preview.js';
import { isAbsolutePath, isDirectory } from '../core/git.js';
import { isSessionId } from '../host/paths.js';
import type { NativeServices } from '../native/bridge.js';
import { cleanEnv, findAntigravityApp, findAntigravityExe } from '../native/launch.js';
import type { NativeUpdate } from '../shared/api.js';
import { isSemver } from '../update/semver.js';
import { createAccounts } from './native/accounts.js';
import { apiRoutes } from './native/api.js';
import { createConversationActions } from './native/conversation-actions.js';
import { createConversationFeed } from './native/conversation-feed.js';
import { createFeedParts } from './native/feed.js';
import { createFiles } from './native/files.js';
import { createPalette } from './native/palette.js';
import type { NativeContext, NativeServiceDeps } from './native/types.js';
import { createUsage } from './native/usage.js';
import { createWorkspace } from './native/workspace.js';
import { copyToClipboard, openOrReveal, revealInFolder } from './reveal.js';
import { ContextCache } from './services/context.js';
import { GitCache } from './services/git.js';
import { QuotaForecasts } from './services/quota.js';

export { cleanName } from './native/files.js';
export { callsReply, recentSpeed, taskOf, turnUsages } from './native/stats.js';
export type { NativeServiceDeps, NativeUpdater } from './native/types.js';

/** The longest paste saved as a file (a log, a dump); past this the window pastes it as usual. */
const PASTE_MAX_CHARS = 5_000_000;
const ACCOUNT_ID = /^[0-9a-f]{12}$/;

/**
 * The services behind ZeroG's components in Antigravity's window: the feed each window gets, and
 * the requests its components send (WINDOW_REQUESTS in src/native/enhance/wire.ts). A request's
 * arguments are checked here and handed to the typed service for its area in ./native/, which
 * reads through the same caches as the API's routes; the few that go through a route itself are
 * listed in ./native/api.ts.
 */
export function createNativeServices(deps: NativeServiceDeps): NativeServices {
  const { settings, log } = deps;
  const ctx: NativeContext = {
    deps,
    git: deps.git ?? new GitCache(),
    forecasts: deps.forecasts ?? new QuotaForecasts({ history: () => deps.quotaHistory?.list() ?? [], lowAt: () => settings.get().quotaAlerts.lowAt }),
    contexts: deps.contexts ?? new ContextCache(deps.telemetry),
    api: apiRoutes(deps.routes),
    async workspaceOf(id) {
      const list = await deps.sessions();
      const raw = list.find((x) => x.id === id)?.workspaces[0];
      const path = raw ? deps.workspacePath(list, raw) : '';
      return path && isAbsolutePath(path) && (await isDirectory(path)) ? path : null;
    },
  };

  // What the window's requests reach on this computer.
  const reveal = deps.reveal ?? ((path: string) => revealInFolder(path));
  const openFile =
    deps.openFile ??
    (async (path: string) => {
      const result = await openOrReveal(path);
      return result === 'opened' ? 'ok' : result;
    });
  const clipboard = deps.clipboard ?? ((text: string) => copyToClipboard(text));
  const openProject =
    deps.openProject ??
    (async (dir: string): Promise<boolean> => {
      if (process.platform === 'darwin') {
        const app = await findAntigravityApp();
        if (!app) return false;
        const child = spawn('/usr/bin/open', ['-a', app, '--', dir], { detached: true, stdio: 'ignore', env: cleanEnv(process.env) });
        child.unref();
        return true;
      }
      const exe = await findAntigravityExe();
      if (!exe) return false;
      const child = spawn(exe, [dir], { detached: true, stdio: 'ignore', env: cleanEnv(process.env) });
      child.unref();
      return true;
    });

  const parts = createFeedParts(ctx);
  const conversation = createConversationFeed(ctx);
  const accounts = createAccounts(ctx);
  const usage = createUsage(ctx);
  const palette = createPalette(ctx);
  const actions = createConversationActions(ctx);
  const files = createFiles(ctx, { reveal, openFile, clipboard });
  const workspace = createWorkspace(ctx, openProject);

  const idArg = (args: Record<string, unknown>): string => {
    const id = args.id;
    if (typeof id !== 'string' || !isSessionId(id)) throw new Error('bad conversation id');
    return id;
  };
  const ai = () => {
    if (!deps.ai) throw new Error('not available');
    return deps.ai;
  };
  const updater = () => {
    const updates = deps.updates?.();
    if (!updates) throw new Error('updates are not available here');
    return updates;
  };

  return {
    async feed(conversationId) {
      const list = await parts.listing();
      const [q, rows, saved, unread] = await Promise.all([
        parts.quota(),
        parts.rows(list),
        accounts.feed(),
        settings.get().nativeUi.titleUnread ? parts.unread(list, conversationId).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      const current = conversationId ? list.find((s) => s.id === conversationId) : undefined;
      let update: NativeUpdate | null = null;
      try {
        update = deps.updates?.()?.forWindow() ?? null;
      } catch (error) {
        log.debug('native', `update: ${(error as Error).message}`);
      }
      const dates: Record<string, string> = {};
      const titles: Record<string, string> = {};
      for (const s of list) {
        if (s.createdAt) dates[s.id] = s.createdAt;
        if (s.id in rows && s.title) titles[s.id] = s.title;
      }
      return {
        quota: q,
        rows,
        groups: parts.groups(list),
        dates,
        titles,
        ...(saved ? { accounts: saved } : {}),
        ...(unread !== undefined ? { unread } : {}),
        ...(update ? { update } : {}),
        conversation: current ? await conversation.read(current, list).catch((error) => {
          log.debug('native', `feed ${current.id.slice(0, 8)}: ${(error as Error).message}`);
          return null;
        }) : null,
      };
    },

    async call(op, args) {
      switch (op) {
        // Conversations: the palette, export, star, branch.
        case 'palette': {
          const q = typeof args.q === 'string' ? args.q.trim().slice(0, 200) : '';
          const limit = typeof args.limit === 'number' && args.limit >= 1 && args.limit <= 20 ? Math.round(args.limit) : 8;
          const kinds = Array.isArray(args.kinds) ? args.kinds.filter((k): k is 'message' | 'reply' | 'code' | 'command' | 'path' => ['message', 'reply', 'code', 'command', 'path'].includes(String(k))) : undefined;
          return palette.search(q, { limit, ...(kinds?.length ? { kinds } : {}) });
        }
        case 'export': {
          const format = args.format === 'json' ? 'json' : args.format === 'md' ? 'md' : null;
          if (!format) throw new Error('bad format');
          const opts = { thinking: args.thinking === true, tools: args.tools !== false };
          if (args.copy !== true) return actions.exportFile(idArg(args), format, opts);
          return actions.exportText(idArg(args), format, opts);
        }
        case 'mark': {
          const id = idArg(args);
          if (typeof args.starred !== 'boolean') throw new Error('starred must be true or false');
          const reply = await actions.star(id, args.starred);
          conversation.forget(id, true);
          return reply;
        }
        case 'fork':
          return actions.fork(idArg(args));
        case 'forkAtStep': {
          const id = idArg(args);
          const step = typeof args.step === 'number' && Number.isInteger(args.step) && args.step >= 0 ? args.step : -1;
          if (step < 0) throw new Error('bad step');
          return actions.forkAt(id, step);
        }

        // Usage: today's figures, a conversation's calls, its subagents.
        case 'today':
          return usage.today();
        case 'calls':
          return usage.calls(idArg(args));
        case 'subagents': {
          const id = idArg(args);
          const want = (Array.isArray(args.ids) ? args.ids : []).filter((x): x is string => isSessionId(x)).map((x) => x.toLowerCase());
          return usage.subagents(id, want);
        }

        // AI helpers, checked and switched on or off as their routes are.
        case 'aiTranslate':
          return ai().translate({ text: args.text, targetLang: args.targetLang, kind: args.kind });
        case 'aiComplete':
          return ai().complete({ draft: args.draft, title: args.title, lang: args.lang });
        case 'aiEnhancePrompt':
          return ai().enhancePrompt({ draft: args.draft, lang: args.lang });

        // Prompt templates and past prompts for the palette.
        case 'prompts': {
          const q = typeof args.q === 'string' ? args.q.trim().slice(0, 200) : '';
          const project = typeof args.project === 'string' ? args.project : '';
          return palette.prompts(q, project, args.history === true);
        }
        case 'promptUsed': {
          if (typeof args.id !== 'string') throw new Error('id is missing');
          return palette.promptUsed(args.id);
        }

        // Accounts.
        case 'accountCheck':
          return accounts.check();
        case 'switchAccount': {
          const mode = args.mode === 'add' ? 'add' : args.mode === 'switch' ? 'switch' : null;
          if (!mode) throw new Error('bad mode');
          const to = typeof args.to === 'string' ? args.to : '';
          if (mode === 'switch' && !ACCOUNT_ID.test(to)) throw new Error('bad account id');
          return accounts.switchTo(mode, mode === 'switch' ? to : undefined, args.force === true);
        }

        // Files: show, open, copy, preview, and long pastes saved as files.
        case 'reveal': {
          const path = typeof args.path === 'string' ? args.path : '';
          if (!path) throw new Error('path is missing');
          return files.reveal(path);
        }
        case 'openFile': {
          const path = typeof args.path === 'string' ? args.path : '';
          if (!path) throw new Error('path is missing');
          return files.open(path);
        }
        case 'clipboard': {
          const text = typeof args.text === 'string' ? args.text : '';
          if (!text) throw new Error('text is missing');
          return files.copy(text);
        }
        case 'previewFile': {
          const path = typeof args.path === 'string' ? args.path.trim() : '';
          if (!path || !isAbsolutePath(path)) throw new Error('path must be absolute');
          return await previewLocalFile(path);
        }
        case 'paste': {
          // Only with "long pastes as files" on: the window checks too, this keeps an old window honest.
          if (!settings.get().nativeUi.pasteToFile) return { ok: false, code: 'off' };
          const id = idArg(args);
          const text = typeof args.text === 'string' ? args.text : '';
          if (!text.trim() || text.length > PASTE_MAX_CHARS) return { ok: false, code: 'size' };
          return files.pasteText(id, text);
        }
        case 'pasteFile': {
          if (!settings.get().nativeUi.pasteToFile) return { ok: false, code: 'off' };
          const id = idArg(args);
          const name = typeof args.name === 'string' ? args.name.trim() : 'file.txt';
          const b64 = typeof args.contentBase64 === 'string' ? args.contentBase64 : '';
          if (!b64 || b64.length > 7_000_000) return { ok: false, code: 'size' };
          return files.pasteFile(id, name, b64);
        }
        case 'pasteUndo':
          return files.undoPaste(typeof args.path === 'string' ? args.path : '');

        // The workspace: git branches, and a dropped folder opened as a project.
        case 'gitBranches':
          return workspace.branches(idArg(args));
        case 'gitSwitch': {
          const id = idArg(args);
          const branch = typeof args.branch === 'string' ? args.branch.trim() : '';
          if (!branch) throw new Error('branch is missing');
          const res = await workspace.switchBranch(id, branch);
          conversation.forget(id);
          return res;
        }
        case 'createProject':
          return workspace.openFolder(typeof args.path === 'string' ? args.path.trim() : '');

        // Settings the window changes itself.
        case 'density': {
          const value = args.value === 'compact' ? 'compact' : args.value === 'native' ? 'native' : null;
          if (!value) throw new Error('bad density');
          await settings.update({ nativeUi: { ...settings.get().nativeUi, density: value } });
          return { ok: true };
        }
        case 'contextTarget': {
          const value = typeof args.value === 'number' ? args.value : Number(args.value);
          if (![0, 256_000, 500_000, 1_000_000].includes(value)) throw new Error('bad context target');
          await settings.update({ nativeUi: { ...settings.get().nativeUi, contextTarget: value } });
          conversation.clear();
          return { ok: true, value };
        }

        // ZeroG's own updates.
        case 'updateNow':
          await updater().updateNow();
          return { ok: true };
        case 'updateLater':
        case 'updateSkip': {
          const updates = updater();
          const version = typeof args.version === 'string' ? args.version.slice(0, 64) : '';
          if (!isSemver(version)) throw new Error('version must be a version number');
          if (op === 'updateSkip') updates.skip(version);
          else updates.later(version);
          return { ok: true };
        }
        default:
          throw new Error(`unknown request ${op.slice(0, 40)}`);
      }
    },
  };
}
