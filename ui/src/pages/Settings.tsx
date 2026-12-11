import { ArrowUpCircle, Bot, Globe, Info, Languages, Lock, Palette, Receipt, Search, Sparkles, Stethoscope, type LucideIcon, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { MetaResponse } from '../../../src/shared/api';
import { useI18n, type MessageKey } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { href, navigate, type Route } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { NativeSettings } from './NativeSettings';
import { About } from './settings-about';
import { AgentSettings } from './settings-agent';
import { AiSettingsCard } from './settings-ai';
import { Appearance } from './settings-appearance';
import { BackupCard } from './settings-backup';
import { Diagnostics } from './settings-diagnostics';
import { searchSettings, SETTINGS_INDEX, SETTINGS_SECTIONS } from './settings-index';
import { Pricing } from './settings-price-rules';
import { CurrencyCard, PricingSourceCard } from './settings-pricing';
import { Privacy } from './settings-privacy';
import { ProxyCard } from './settings-proxy';
import { SearchResults, strip, useFocusSetting, type Found } from './settings-search';
import { RemoteDataCard, ShareCard } from './settings-share';
import { UpdateHistoryCard, UpdateSettingsCard, UpdateStatusCard } from './Updates';

const SECTIONS = SETTINGS_SECTIONS;
type Section = (typeof SECTIONS)[number];
const SECTION_ICON: Record<Section, LucideIcon> = { appearance: Palette, native: Languages, network: Globe, ai: Sparkles, agent: Bot, pricing: Receipt, privacy: Lock, updates: ArrowUpCircle, diagnostics: Stethoscope, about: Info };

export function SettingsPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const raw = route.params.get('section');
  const section: Section = (SECTIONS as readonly string[]).includes(raw ?? '') ? (raw as Section) : 'appearance';
  const meta = useResource<MetaResponse>('/api/meta', { pollMs: 15_000 });
  const { settings } = usePrefs();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  useFocusSetting(section, route.params.get('focus'));

  const items = useMemo<Found[]>(
    () =>
      SETTINGS_INDEX.map((entry) => ({
        entry,
        label: strip(t(entry.label)),
        hint: entry.hint ? strip(t(entry.hint)) : '',
        group: entry.group ? strip(t(entry.group)) : '',
        section: entry.page ? t(`nav.${entry.page}` as MessageKey) : t(`settings.${entry.section}` as MessageKey),
      })),
    [t],
  );
  const results = useMemo(() => searchSettings(items, query).slice(0, 40), [items, query]);
  const searching = query.trim() !== '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts at the first result
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    document.getElementById(`set-r-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // "/" puts the cursor in the search box, as in Antigravity's own lists.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target as HTMLElement | null;
      if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
      e.preventDefault();
      box.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const open = (f: Found) => {
    setQuery('');
    if (f.entry.page) navigate(f.entry.page);
    else navigate('settings', { section: f.entry.section, focus: f.entry.id });
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (query) {
        e.preventDefault();
        setQuery('');
      } else box.current?.blur();
    } else if (!results.length) return;
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = results[active];
      if (hit) open(hit);
    }
  };

  return (
    <div className="page">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <div className="settings">
        <nav className="settings__nav" aria-label={t('settings.title')}>
          <label className="search settings__search">
            <Search />
            <input
              ref={box}
              className="input"
              type="search"
              value={query}
              placeholder={t('settings.search')}
              aria-label={t('settings.search')}
              role="combobox"
              aria-expanded={searching}
              aria-controls="settings-results"
              aria-activedescendant={searching && results.length ? `set-r-${active}` : undefined}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
            />
            {query ? (
              <button type="button" className="settings__clear" onClick={() => (setQuery(''), box.current?.focus())} aria-label={t('settings.searchClear')}>
                <X />
              </button>
            ) : (
              <kbd className="kbd settings__key" aria-hidden="true">
                /
              </kbd>
            )}
          </label>
          {SECTIONS.map((s) => {
            const Icon = SECTION_ICON[s];
            return (
              <a key={s} className={`settings__link ${s === section && !searching ? 'is-active' : ''}`} href={href('settings', { section: s })} aria-current={s === section ? 'page' : undefined} onClick={() => setQuery('')}>
                <Icon />
                <span className="settings__label" title={t(`settings.${s}`)}>{t(`settings.${s}`)}</span>
              </a>
            );
          })}
        </nav>
        {searching ? (
          <div className="settings__body" key="search">
            <SearchResults results={results} query={query} active={active} onOpen={open} onHover={setActive} />
          </div>
        ) : (
        <div className="settings__body" key={section}>
          {section === 'appearance' && <Appearance />}
          {section === 'native' && <NativeSettings />}
          {section === 'network' && <ProxyCard />}
          {section === 'ai' && <AiSettingsCard />}
          {section === 'agent' && <AgentSettings />}
          {section === 'pricing' && (
            <>
              <CurrencyCard />
              <PricingSourceCard />
              {settings.pricingSource === 'custom' && <Pricing />}
            </>
          )}
          {section === 'privacy' && (
            <>
              <Privacy meta={meta.data} />
              <ShareCard />
              <RemoteDataCard />
              <BackupCard />
            </>
          )}
          {section === 'updates' && (
            <>
              <UpdateStatusCard />
              <UpdateSettingsCard />
              <UpdateHistoryCard />
            </>
          )}
          {section === 'diagnostics' && <Diagnostics />}
          {section === 'about' && <About meta={meta.data} error={meta.error} reload={meta.reload} />}
        </div>
        )}
      </div>
    </div>
  );
}
