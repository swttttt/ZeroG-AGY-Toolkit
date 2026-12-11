import { ArrowRight, CornerDownLeft, Download, FileCode, FolderSearch, Languages, MessageSquareText, MessagesSquare, Monitor, Moon, PanelLeft, RotateCw, Search, Sun, SquareTerminal, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { LOCALES, type FindKind, type FindResponse, type SessionsResponse, type ThemeMode } from '../../../src/shared/api';
import { Kbd } from '../components/ui';
import { LOCALE_NAMES, useI18n } from '../i18n';
import { download } from '../lib/api';
import { minQuery } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { refreshAll, useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { catchUpIndex } from '../lib/search-index';
import { useToast } from '../lib/toast';
import { ALL_ITEMS } from './nav';

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void | Promise<void>;
}

function matches(cmd: Command, q: string): boolean {
  if (!q) return true;
  const hay = `${cmd.label} ${cmd.hint ?? ''} ${cmd.keywords ?? ''}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((part) => hay.includes(part));
}

const FOCUSABLE = 'input, button, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Mounted only while open (App.tsx), so every opening starts empty. A modal
 * dialog: Tab stays inside it, and closing gives focus back to whatever had
 * it before.
 */
export function CommandPalette({ onClose, onToggleSidebar }: { onClose: () => void; onToggleSidebar: () => void }) {
  const { t } = useI18n();
  const { update, settings } = usePrefs();
  const toast = useToast();
  const uid = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sessions = useResource<SessionsResponse>('/api/sessions');
  // What the conversations say, from the local index (when it is on).
  const q = useDebounced(query.trim(), 220);
  const longEnough = q.length >= minQuery(q);
  const found = useResource<FindResponse>(settings.sessionIndex && longEnough ? `/api/explorer/find?q=${encodeURIComponent(q)}&limit=6` : null, { maxAgeMs: 10_000 });
  // A search only reads the index: when it shows the index behind, ask for it to catch up.
  useEffect(() => void catchUpIndex(found.data?.index), [found.data?.index]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    inputRef.current?.focus();
    return () => {
      // Back to where the user was, unless they have since put focus somewhere else on purpose.
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || dialogRef.current?.contains(now))) opener.focus({ preventScroll: true });
    };
  }, []);

  const trapFocus = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled'));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey ? active === first || !dialogRef.current.contains(active) : active === last || !dialogRef.current.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };

  const commands = useMemo<Command[]>(() => {
    const pages: Command[] = ALL_ITEMS.map((item) => ({
      id: `page:${item.id}`,
      group: t('palette.pages'),
      label: t(item.label),
      icon: item.icon,
      keywords: item.id,
      run: () => navigate(item.id),
    }));
    const themes: [ThemeMode, LucideIcon, string][] = [
      ['system', Monitor, t('settings.themeSystem')],
      ['dark', Moon, t('settings.themeDark')],
      ['light', Sun, t('settings.themeLight')],
    ];
    const actions: Command[] = [
      { id: 'refresh', group: t('palette.actions'), label: t('palette.refresh'), icon: RotateCw, keywords: 'reload refresh', run: () => refreshAll() },
      {
        id: 'export',
        group: t('palette.actions'),
        label: t('palette.exportCsv'),
        icon: Download,
        keywords: 'csv export usage',
        run: async () => {
          try {
            const name = await download('/api/usage/export?days=30&format=csv', 'zerog-usage.csv');
            toast(t('usage.exported', { file: name }));
          } catch (error) {
            toast((error as Error).message, 'bad');
          }
        },
      },
      { id: 'sidebar', group: t('palette.actions'), label: t('palette.toggleSidebar'), icon: PanelLeft, keywords: 'sidebar', run: onToggleSidebar },
    ];
    const prefs: Command[] = [
      ...themes.map(([mode, icon, name]) => ({ id: `theme:${mode}`, group: t('palette.preferences'), label: t('palette.theme', { name }), icon, keywords: `theme ${mode}`, run: () => update({ theme: mode }).catch(() => {}) })),
      ...LOCALES.map((loc) => ({ id: `lang:${loc}`, group: t('palette.preferences'), label: t('palette.language', { name: LOCALE_NAMES[loc] }), icon: Languages, keywords: `language ${loc} ${LOCALE_NAMES[loc]}`, run: () => update({ language: loc }).catch(() => {}) })),
    ];
    const recent: Command[] = (sessions.data?.sessions ?? []).slice(0, 60).map((s) => ({
      id: `session:${s.id}`,
      group: t('palette.sessions'),
      label: s.title || s.id.slice(0, 8),
      hint: s.workspaces[0],
      icon: MessagesSquare,
      keywords: s.id,
      run: () => navigate('sessions', { id: s.id }),
    }));
    const KIND_ICON: Record<FindKind, LucideIcon> = { message: MessageSquareText, reply: MessageSquareText, command: SquareTerminal, path: FolderSearch, code: FileCode };
    const content: Command[] = (found.data?.hits ?? []).map((h) => ({
      id: `content:${h.sessionId}:${h.step}:${h.kind}`,
      group: t('palette.content'),
      label: h.text.replace(/\s+/g, ' ').trim(),
      hint: h.title,
      icon: KIND_ICON[h.kind],
      // Already matched by the index: keep it whatever the label shows.
      keywords: found.data!.query,
      run: () => navigate('sessions', { id: h.sessionId, step: String(h.step), q: found.data!.query, mode: 'local' }),
    }));
    if (found.data && found.data.total > content.length) {
      content.push({ id: 'content:more', group: t('palette.content'), label: t('palette.contentMore', { q: found.data.query }), icon: Search, keywords: found.data.query, run: () => navigate('sessions', { q: found.data!.query, mode: 'local' }) });
    }
    return [...pages, ...actions, ...prefs, ...content, ...recent];
  }, [t, update, toast, onToggleSidebar, sessions.data, found.data]);

  const filtered = useMemo(() => {
    const list = commands.filter((c) => matches(c, query.trim()));
    // Sessions only appear once the user types: the empty palette stays short.
    return query.trim() ? list.filter((c) => !c.id.startsWith('content:') || found.data?.query === query.trim()).slice(0, 40) : list.filter((c) => !c.id.startsWith('session:') && !c.id.startsWith('lang:') && !c.id.startsWith('content:'));
  }, [commands, query, found.data]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts at the first item
  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const run = (cmd: Command | undefined) => {
    if (!cmd) return;
    onClose();
    void cmd.run();
  };

  // Consecutive commands of one group, each group a labelled group of options (headings are not options).
  const groups: { name: string; items: { cmd: Command; i: number }[] }[] = [];
  filtered.forEach((cmd, i) => {
    const last = groups[groups.length - 1];
    if (last?.name === cmd.group) last.items.push({ cmd, i });
    else groups.push({ name: cmd.group, items: [{ cmd, i }] });
  });
  const optionId = (i: number) => `${uid}-opt-${i}`;

  return (
    <div className="palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t('nav.search')} ref={dialogRef} onKeyDown={trapFocus}>
        <div className="palette__input">
          <Search />
          <input
            ref={inputRef}
            value={query}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-label={t('nav.search')}
            placeholder={t('palette.placeholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(filtered[index]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            aria-activedescendant={filtered[index] ? optionId(index) : undefined}
            aria-controls={`${uid}-list`}
          />
          <Kbd>Esc</Kbd>
        </div>
        {filtered.length === 0 && <div className="palette__empty">{t('palette.empty')}</div>}
        <div className="palette__list" id={`${uid}-list`} role="listbox" aria-label={t('nav.search')} ref={listRef} hidden={filtered.length === 0}>
          {groups.map((g, gi) => (
            <div key={`${gi}:${g.name}`} role="group" aria-labelledby={`${uid}-group-${gi}`}>
              {/* Names the group (aria-labelledby reads hidden text); not an option itself. */}
              <div className="palette__group" id={`${uid}-group-${gi}`} aria-hidden="true">
                {g.name}
              </div>
              {g.items.map(({ cmd, i }) => {
                const Icon = cmd.icon;
                return (
                  <div key={cmd.id} id={optionId(i)} data-index={i} role="option" aria-selected={i === index} className={`palette__item ${i === index ? 'is-active' : ''}`} onMouseMove={() => setIndex(i)} onClick={() => run(cmd)}>
                    <Icon className="palette__icon" aria-hidden />
                    <span className="truncate">{cmd.label}</span>
                    {cmd.hint && <span className="palette__hint truncate">{cmd.hint}</span>}
                    {i === index && <ArrowRight className="palette__go" aria-hidden />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette__foot">
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> {t('palette.select')}
          </span>
          <span>
            <Kbd>
              <CornerDownLeft size={10} />
            </Kbd>{' '}
            {t('palette.open')}
          </span>
        </div>
      </div>
    </div>
  );
}
