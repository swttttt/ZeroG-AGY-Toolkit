import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DASHBOARD_CARDS, DEFAULT_AI_SETTINGS, DEFAULT_NATIVE_UI, type Settings } from '../../../src/shared/api';
import { DEFAULT_UPDATE_SETTINGS } from '../../../src/shared/update';
import { guessLocale, isLocale } from '../i18n';
import { postJson, request } from './api';

const LOCAL_KEY = 'zerog.prefs.v1';

const FALLBACK: Settings = {
  language: 'en',
  languageFollowsSystem: true,
  theme: 'system',
  motion: 'full',
  density: 'comfortable',
  pricing: [],
  pricingNote: '',
  pricingSource: 'preset',
  pricingMode: 'current',
  taskNotify: 'all',
  nativeTranslate: true,
  nativeCollectMisses: false,
  agentRuleProgress: false,
  agentRuleEfficientIO: false,
  currency: 'USD',
  fxRates: { CNY: { rate: 7.2, source: 'manual' } },
  fxAuto: false,
  fxFetchedAt: '',
  shareDir: '',
  shareDeviceName: '',
  shareTitles: false,
  dashboard: { order: [...DASHBOARD_CARDS], hidden: [], layout: 'detailed' },
  quotaAlerts: { lowAt: 0.2, notifyRecovered: true },
  systemNotify: { quota: true, context: true },
  sessionIndex: true,
  nativeUi: DEFAULT_NATIVE_UI,
  updates: DEFAULT_UPDATE_SETTINGS,
  accountRefresh: { enabled: false, intervalMin: 60 },
  accountAutoSwitch: { mode: 'suggest', threshold: 0.1 },
  tray: { enabled: false },
  proxy: { enabled: false, url: '', forceHttp1: false },
  nativeAutoRelaunchMac: false,
  quotaView: 'all',
  includeCliUsage: true,
  sshUsageHosts: [],
  ai: DEFAULT_AI_SETTINGS,
};

/** Cached copy so the first paint already has the right language and theme. */
function readLocal(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as Partial<Settings> | null;
    if (raw && isLocale(raw.language)) {
      const d = raw.dashboard;
      // A layout saved by another version, or not at all: the default until the server's arrives.
      const dashboard = d && Array.isArray(d.order) && Array.isArray(d.hidden) && (d.layout === 'detailed' || d.layout === 'compact') ? d : FALLBACK.dashboard;
      return { ...FALLBACK, ...raw, dashboard } as Settings;
    }
  } catch {
    // storage can be unavailable in sandboxed frames
  }
  // First run: the system's language (the page's own list), until the server says which it uses.
  return { ...FALLBACK, language: guessLocale(typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]) };
}

/** The language the panel opens in (main.tsx loads its dictionary before the first render). */
export function initialLanguage(): Settings['language'] {
  return readLocal().language;
}

/**
 * Settings as the server sent them are a new object every time, even when
 * nothing changed; every page reads them, so keep the object we have then.
 */
function sameSettings(a: Settings, b: Settings): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function writeLocal(s: Settings) {
  try {
    // The dashboard's layout too: the first paint then mounts only the cards the user shows, and hidden ones fetch nothing.
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ language: s.language, languageFollowsSystem: s.languageFollowsSystem, theme: s.theme, motion: s.motion, density: s.density, dashboard: s.dashboard }));
  } catch {
    // ignore
  }
}

/** Reads the host's theme (pushed by Antigravity's preload as CSS variables). */
function hostScheme(): 'dark' | 'light' | null {
  const bg = document.documentElement.style.getPropertyValue('--background').trim();
  if (!bg) return null;
  const probe = document.createElement('span');
  probe.style.color = bg;
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g)?.map(Number);
  probe.remove();
  if (!rgb || rgb.length < 3) return null;
  const [r, g, b] = rgb as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? 'dark' : 'light';
}

function useResolvedTheme(mode: Settings['theme']): 'dark' | 'light' {
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const [system, setSystem] = useState<'dark' | 'light'>(() => hostScheme() ?? (media?.matches === false ? 'light' : 'dark'));
  useEffect(() => {
    const update = () => setSystem(hostScheme() ?? (media?.matches === false ? 'light' : 'dark'));
    media?.addEventListener('change', update);
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    return () => {
      media?.removeEventListener('change', update);
      mo.disconnect();
    };
  }, [media]);
  return mode === 'system' ? system : mode;
}

interface PrefsContextValue {
  settings: Settings;
  loaded: boolean;
  resolvedTheme: 'dark' | 'light';
  update: (patch: Partial<Settings>) => Promise<void>;
  /** Re-reads settings the server changed on its own (fetched rates, for example). */
  reload: () => Promise<void>;
}

const PrefsContext = createContext<PrefsContextValue | null>(null);

export function PrefsProvider({ children, onError }: { children: ReactNode; onError: (message: string) => void }) {
  const [settings, setSettings] = useState<Settings>(readLocal);
  const [loaded, setLoaded] = useState(false);
  const resolvedTheme = useResolvedTheme(settings.theme);
  // Last state confirmed by the server, and a sequence number so a slow
  // response can never overwrite a newer change made in the meantime.
  const confirmed = useRef<Settings>(settings);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const at = seq.current;
    const s = await request<Settings>('/api/settings');
    confirmed.current = s;
    // A change made while this was in flight wins over the loaded copy.
    if (seq.current === at) {
      setSettings((prev) => {
        if (sameSettings(prev, s)) return prev;
        writeLocal(s);
        return s;
      });
    }
  }, []);

  useEffect(() => {
    reload()
      .catch(() => {})
      .finally(() => setLoaded(true));
    // The server may change settings on its own (the daily rate refresh); pick that up on return.
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload().catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.motion = settings.motion;
    root.dataset.density = settings.density;
  }, [resolvedTheme, settings.motion, settings.density]);

  const update = useCallback(
    async (patch: Partial<Settings>) => {
      const id = ++seq.current;
      setSettings((s) => {
        const next = { ...s, ...patch };
        writeLocal(next);
        return next;
      });
      try {
        const saved = await postJson<Settings>('/api/settings', patch);
        confirmed.current = saved;
        if (id === seq.current) {
          // Usually what we already show (the change was applied at once): then nothing re-renders.
          setSettings((prev) => {
            if (sameSettings(prev, saved)) return prev;
            writeLocal(saved);
            return saved;
          });
        }
      } catch (error) {
        // Roll back only the fields this patch touched.
        setSettings((s) => {
          const reverted = { ...s };
          for (const key of Object.keys(patch) as (keyof Settings)[]) (reverted as Record<string, unknown>)[key] = confirmed.current[key];
          writeLocal(reverted);
          return reverted;
        });
        onError((error as Error).message);
        throw error;
      }
    },
    [onError],
  );

  const value = useMemo(() => ({ settings, loaded, resolvedTheme, update, reload }), [settings, loaded, resolvedTheme, update, reload]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsContextValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs outside PrefsProvider');
  return ctx;
}
