import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I18nProvider, useI18n } from './i18n';
import { PrefsProvider, usePrefs } from './lib/prefs';
import { useRoute, type Route } from './lib/router';
import { ToastProvider, useToast } from './lib/toast';
import { AccountsPage } from './pages/Accounts';
import { InstancesPage } from './pages/Instances';
import { ProjectsPage } from './pages/Projects';
import { TasksPage } from './pages/Tasks';
import { ContextPage } from './pages/Context';
import { DashboardPage } from './pages/Dashboard';
import { PromptsPage } from './pages/Prompts';
import { QuotaPage } from './pages/Quota';
import { SessionsPage } from './pages/Sessions';
import { SettingsPage } from './pages/Settings';
import { UsagePage } from './pages/Usage';
import { UpdatesPage } from './pages/Updates';
import { WorkbenchPage } from './pages/Workbench';
import { UpdateWatcher } from './shell/UpdateWatcher';
import { CommandPalette } from './shell/CommandPalette';
import { Sidebar } from './shell/Sidebar';
import { RestartBanner } from './shell/RestartBanner';
import { QuotaWatcher } from './shell/QuotaWatcher';
import { TaskWatcher } from './shell/TaskWatcher';
import { AccountWatcher } from './shell/AccountWatcher';
import { NavigateWatcher } from './shell/NavigateWatcher';

const COLLAPSE_KEY = 'zerog.sidebar.collapsed';
const NARROW = 900;

function readCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(COLLAPSE_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // storage unavailable
  }
  return window.innerWidth < NARROW;
}

function pageFor(route: Route) {
  switch (route.page) {
    case 'dashboard':
      return <DashboardPage />;
    case 'usage':
      return <UsagePage />;
    case 'context':
      return <ContextPage route={route} />;
    case 'quota':
      return <QuotaPage route={route} />;
    case 'sessions':
      return <SessionsPage route={route} />;
    case 'tasks':
      return <TasksPage />;
    case 'accounts':
      return <AccountsPage />;
    case 'instances':
      return <InstancesPage />;
    case 'workspace':
      return <ProjectsPage route={route} />;
    case 'workbench':
      return <WorkbenchPage />;
    case 'prompts':
      return <PromptsPage route={route} />;
    case 'updates':
      return <UpdatesPage />;
    case 'settings':
      return <SettingsPage route={route} />;
  }
}

/** Something the user is typing into: a page change must not take focus from it. */
function isTyping(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(el.type);
}

/** The background watchers: no props, so the shell's own updates (palette, sidebar) never re-render them. */
const Watchers = memo(function Watchers() {
  return (
    <>
      <TaskWatcher />
      <QuotaWatcher />
      <AccountWatcher />
      <NavigateWatcher />
      <UpdateWatcher />
    </>
  );
});

const Shell = memo(function Shell() {
  const route = useRoute();
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const shownPage = useRef(route.page);

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        // ignore
      }
      return !c;
    });
  }, []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  // The Aux Pane is often narrow: fold the sidebar automatically below 900 px
  // unless the user chose a state explicitly.
  useEffect(() => {
    const mq = matchMedia(`(max-width: ${NARROW - 1}px)`);
    const on = () => {
      let explicit = false;
      try {
        explicit = localStorage.getItem(COLLAPSE_KEY) !== null;
      } catch {
        // ignore
      }
      if (!explicit) setCollapsed(mq.matches);
    };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Capture phase + preventDefault: the host preload forwards unhandled key
  // events to Antigravity, so ⌘K / Ctrl+K must be claimed before it sees them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    document.title = `ZeroG · ${t(`nav.${route.page}`)}`;
    mainRef.current?.scrollTo({ top: 0 });
  }, [route.page, t]);

  // A new page: its heading takes focus, so a screen reader announces it and
  // Tab continues from the top of the page. Not on the first page (the panel
  // just opened), not while the panel's window is in the background (the user
  // is working in Antigravity), and never away from something being typed in.
  useEffect(() => {
    if (shownPage.current === route.page) return;
    shownPage.current = route.page;
    if (!document.hasFocus() || isTyping(document.activeElement)) return;
    const main = mainRef.current;
    (main?.querySelector<HTMLElement>('.page-head h1') ?? main)?.focus({ preventScroll: true });
  }, [route.page]);

  // The page only renders again when the route changes: opening the palette or folding the sidebar leaves it alone.
  const page = useMemo(
    () => (
      <>
        <RestartBanner />
        {pageFor(route)}
      </>
    ),
    [route],
  );

  return (
    <div className="app">
      <Sidebar page={route.page} collapsed={collapsed} onToggle={toggle} onSearch={openPalette} />
      <main className="main" key={route.page} ref={mainRef} tabIndex={-1}>
        {page}
      </main>
      {paletteOpen && <CommandPalette onClose={closePalette} onToggleSidebar={toggle} />}
      <Watchers />
    </div>
  );
});

function Localised() {
  const { settings } = usePrefs();
  return (
    <I18nProvider locale={settings.language}>
      <Shell />
    </I18nProvider>
  );
}

function WithPrefs() {
  const toast = useToast();
  const onError = useCallback((message: string) => toast(message, 'bad'), [toast]);
  return (
    <PrefsProvider onError={onError}>
      <Localised />
    </PrefsProvider>
  );
}

export function App() {
  return (
    <ToastProvider>
      <WithPrefs />
    </ToastProvider>
  );
}
