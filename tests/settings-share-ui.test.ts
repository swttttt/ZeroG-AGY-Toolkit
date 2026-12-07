import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Settings } from '../src/shared/api';
import { I18nProvider } from '../ui/src/i18n';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';
import { PrefsProvider } from '../ui/src/lib/prefs';
import { ToastProvider } from '../ui/src/lib/toast';
import { RemoteDataCard, ShareCard } from '../ui/src/pages/settings-share';

/**
 * The settings page's remote controls change other machines (an SSH host, a WSL2 distro) or
 * replace this computer's settings: each asks first, and a settings pull shows what it changes.
 */

type Reply = { status?: number; data: unknown };
type Post = { path: string; body: Record<string, unknown> };

const GLOBALS = ['window', 'document', 'navigator', 'localStorage', 'location', 'HTMLElement', 'HTMLDialogElement', 'HTMLInputElement', 'Element', 'Node', 'Text', 'Event', 'MouseEvent', 'KeyboardEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
const saved = new Map<string, PropertyDescriptor | undefined>();
let win: Window;
let root: Root | null = null;
let posts: Post[] = [];
let onPost: (path: string, body: Record<string, unknown>) => Reply;

const settings: Settings = { ...DEFAULT_SETTINGS, language: 'zh-CN', languageFollowsSystem: false, shareDir: 'D:\\Sync', sshUsageHosts: ['dev-box'] };
const GET: Record<string, unknown> = {
  '/api/settings': settings,
  '/api/ssh/remote': { ssh: true, configuredHosts: ['dev-box'], hosts: [{ host: 'dev-box', configured: true, sessions: 2, records: 5, fetchedAt: '2026-12-07T08:00:00Z' }, { host: 'old-box', configured: false, sessions: 1, records: 1, fetchedAt: '2026-12-01T08:00:00Z' }] },
  '/api/wsl/status': { supported: true, mode: 'windows-host', distros: [{ name: 'Ubuntu-24.04', state: 'Running', version: 2, default: true }] },
  '/api/share': { folder: 'ZeroG-usage', hostName: 'desk', devices: [], lastWrite: null, writeError: null },
  '/api/settings/backups': { backups: [] },
};

beforeEach(() => {
  win = new Window({ url: 'http://127.0.0.1/' });
  for (const name of GLOBALS) {
    // Some are getters on Node's globalThis (navigator): replaced by property, put back the same way.
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    const value = (win as unknown as Record<string, unknown>)[name];
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: typeof value === 'function' && /^[a-z]/.test(name) ? (value as (...a: unknown[]) => unknown).bind(win) : value });
  }
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  posts = [];
  onPost = () => ({ data: { ok: true } });
  (win as unknown as { sidecar: unknown }).sidecar = {
    fetch: async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      let reply: Reply;
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        posts.push({ path, body });
        reply = onPost(path, body);
      } else {
        reply = path in GET ? { data: GET[path] } : { status: 404, data: { error: 'not here', code: 'not_found' } };
      }
      return new Response(JSON.stringify(reply.data), { status: reply.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    },
  };
  const host = win.document.createElement('div');
  win.document.body.appendChild(host);
  root = createRoot(host as unknown as HTMLElement);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  await win.happyDOM.close();
  for (const [name, desc] of saved) {
    if (desc) Object.defineProperty(globalThis, name, desc);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)));

async function render(card: () => ReactNode) {
  const i18n = createElement(I18nProvider, { locale: 'zh-CN', children: card() });
  const tree = createElement(ToastProvider, { children: createElement(PrefsProvider, { onError: () => {}, children: i18n }) });
  await act(async () => root!.render(tree));
  await settle();
}

const buttons = (scope: ParentNode = document) => [...scope.querySelectorAll('button')] as HTMLButtonElement[];
function button(text: string, scope: ParentNode = document): HTMLButtonElement {
  const found = buttons(scope).find((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text);
  if (!found) throw new Error(`no button "${text}" among: ${buttons(scope).map((b) => b.textContent?.trim() || b.getAttribute('aria-label')).join(' | ')}`);
  return found;
}
const openDialog = () => document.querySelector('dialog[open]') as HTMLDialogElement | null;
/** The dialog's confirm button: the last one in its footer. */
const confirmButton = () => buttons(openDialog()!.querySelector('.dialog__foot')!).at(-1)!;
async function click(el: HTMLElement) {
  await act(async () => el.click());
  await settle();
}
const posted = (path: string) => posts.filter((p) => p.path === path);

describe('settings page: remote changes are asked first', () => {
  it('asks before signing a WSL2 distro in, restoring it, or stopping its server', async () => {
    await render(() => createElement(RemoteDataCard));
    const s = zhCN.settings;

    for (const [label, path] of [
      [s.wslSyncAuth, '/api/wsl/sync-auth'],
      [s.wslRestoreAuth, '/api/wsl/restore-auth'],
      [s.wslStop, '/api/wsl/restart-server'],
    ] as const) {
      await click(button(label));
      expect(posted(path), path).toEqual([]);
      expect(openDialog()?.textContent).toContain('Ubuntu-24.04');
      await click(confirmButton());
      expect(posted(path)).toEqual([{ path, body: { distro: 'Ubuntu-24.04', confirm: true } }]);
      expect(openDialog()).toBeNull();
    }
    // The stop is named for what it does; the old "restart" label is gone.
    expect(document.body.textContent).not.toContain('重启服务');
  });

  it('cancelling sends nothing', async () => {
    await render(() => createElement(RemoteDataCard));
    await click(button(zhCN.settings.wslStop));
    await click(button(zhCN.common.cancel, openDialog()!));
    await click(button(zhCN.settings.sshRemotePushSet));
    await click(button(zhCN.common.cancel, openDialog()!));
    expect(posts).toEqual([]);
  });

  it('asks before pushing settings to an SSH host', async () => {
    await render(() => createElement(RemoteDataCard));
    await click(button(zhCN.settings.sshRemotePushSet));
    expect(posted('/api/ssh/settings/push')).toEqual([]);
    expect(openDialog()?.textContent).toContain('~/.zerog/synced-settings.json');
    await click(confirmButton());
    expect(posted('/api/ssh/settings/push')).toEqual([{ path: '/api/ssh/settings/push', body: { host: 'dev-box', confirm: true } }]);
  });

  it('shows what an SSH settings pull changes, and applies the file it showed', async () => {
    let digest = 'aaa';
    onPost = (path, body) => {
      if (path !== '/api/ssh/settings/pull') return { data: {} };
      if (body.apply !== true) return { data: { host: 'dev-box', preview: { changed: ['currency'], skipped: [], app: '0.6.2' }, digest } };
      // The file on the host changed after the first preview.
      if (body.expect !== digest) return { status: 409, data: { error: 'changed', code: 'settings_changed' } };
      return { data: { host: 'dev-box', applied: true, settings, changed: ['currency'], skipped: [], backup: null } };
    };
    await render(() => createElement(RemoteDataCard));
    await click(button(zhCN.settings.sshRemotePullSet));
    expect(posted('/api/ssh/settings/pull')).toEqual([{ path: '/api/ssh/settings/pull', body: { host: 'dev-box' } }]);
    const dialog = openDialog()!;
    expect(dialog.textContent).toContain('dev-box');
    expect(dialog.querySelectorAll('.set-changes li')).toHaveLength(1);

    digest = 'bbb';
    await click(confirmButton());
    // Refused as stale: the dialog stays, with the file as it is now.
    expect(posted('/api/ssh/settings/pull').at(-2)!.body).toEqual({ host: 'dev-box', apply: true, expect: 'aaa' });
    expect(posted('/api/ssh/settings/pull').at(-1)!.body).toEqual({ host: 'dev-box' });
    expect(openDialog()).not.toBeNull();

    await click(confirmButton());
    expect(posted('/api/ssh/settings/pull').at(-1)!.body).toEqual({ host: 'dev-box', apply: true, expect: 'bbb' });
    expect(openDialog()).toBeNull();
  });

  it('asks before removing a host, and removes hosts that are only cached too', async () => {
    onPost = (path, body) => ({ data: path === '/api/ssh/remote/remove' ? { ok: true, host: body.host, removed: true } : {} });
    await render(() => createElement(RemoteDataCard));
    const remove = (host: string) => button(zhCN.settings.sshRemoteRemoveTitle.replace('{host}', host));
    await click(remove('old-box'));
    expect(posted('/api/ssh/remote/remove')).toEqual([]);
    await click(confirmButton());
    expect(posted('/api/ssh/remote/remove')).toEqual([{ path: '/api/ssh/remote/remove', body: { host: 'old-box' } }]);
    await click(remove('dev-box'));
    await click(confirmButton());
    expect(posted('/api/ssh/remote/remove').at(-1)).toEqual({ path: '/api/ssh/remote/remove', body: { host: 'dev-box' } });
  });

  it('shows what a shared-folder settings pull changes before applying it', async () => {
    onPost = (path, body) => {
      if (path !== '/api/share/settings/pull') return { data: {} };
      if (body.apply !== true) return { data: { preview: { changed: ['currency', 'theme'], skipped: [{ key: 'proxy', reason: 'local' }] }, digest: 'ccc' } };
      return { data: { applied: true, settings, changed: ['currency', 'theme'], skipped: [], backup: null } };
    };
    await render(() => createElement(ShareCard));
    await click(button(zhCN.settings.shareSettingsPull));
    expect(posted('/api/share/settings/pull')).toEqual([{ path: '/api/share/settings/pull', body: {} }]);
    expect(openDialog()!.querySelectorAll('.set-changes li')).toHaveLength(2);
    await click(confirmButton());
    expect(posted('/api/share/settings/pull').at(-1)!.body).toEqual({ apply: true, expect: 'ccc' });
    expect(openDialog()).toBeNull();
  });
});
