import { useEffect, useState } from 'react';

export const PAGES = ['dashboard', 'usage', 'context', 'quota', 'sessions', 'tasks', 'accounts', 'instances', 'workspace', 'workbench', 'prompts', 'updates', 'settings'] as const;
export type PageId = (typeof PAGES)[number];

export interface Route {
  page: PageId;
  params: URLSearchParams;
}

function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = raw.split('?');
  const page = (PAGES as readonly string[]).includes(path) ? (path as PageId) : 'dashboard';
  return { page, params: new URLSearchParams(query) };
}

export function href(page: PageId, params?: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v) q.set(k, v);
  const qs = q.toString();
  return `#/${page === 'dashboard' ? '' : page}${qs ? `?${qs}` : ''}`;
}

export function navigate(page: PageId, params?: Record<string, string | undefined>, replace = false): void {
  const next = href(page, params);
  if (replace) {
    try {
      history.replaceState(null, '', next);
    } catch {
      window.location.hash = next;
    }
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (window.location.hash !== next) {
    window.location.hash = next;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
