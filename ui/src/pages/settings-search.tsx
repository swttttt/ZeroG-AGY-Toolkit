import { CornerDownLeft } from 'lucide-react';
import { Fragment, useEffect, type ReactNode } from 'react';
import { EmptyState } from '../components/states';
import { useI18n } from '../i18n';
import { href } from '../lib/router';
import { fold, type SettingEntry, type SettingsSection } from './settings-index';

/** Words of the label that the query holds, marked. */
function marked(text: string, query: string): ReactNode {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  const hits = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    const at = lower.indexOf(w);
    if (at >= 0) for (let i = at; i < at + w.length && i < text.length; i++) hits[i] = true;
  }
  const out: ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    const on = hits[i];
    let j = i;
    while (j < text.length && hits[j] === on) j++;
    out.push(on ? <mark key={i}>{text.slice(i, j)}</mark> : <Fragment key={i}>{text.slice(i, j)}</Fragment>);
    i = j;
  }
  return out;
}

export interface Found {
  entry: SettingEntry;
  label: string;
  hint: string;
  group: string;
  section: string;
}

/** Results across every section (and the settings kept on other pages); Enter or a click goes to the setting. */
export function SearchResults({ results, query, active, onOpen, onHover }: { results: Found[]; query: string; active: number; onOpen: (f: Found) => void; onHover: (i: number) => void }) {
  const { t } = useI18n();
  if (!results.length) return <EmptyState title={t('settings.searchEmpty', { q: query.trim() })} />;
  return (
    <ul className="set-results" role="listbox" id="settings-results" aria-label={t('settings.search')}>
      {results.map((r, i) => (
        <li key={r.entry.id} role="option" id={`set-r-${i}`} aria-selected={i === active}>
          <button type="button" className={`set-result ${i === active ? 'is-active' : ''}`} tabIndex={-1} onClick={() => onOpen(r)} onMouseMove={() => i !== active && onHover(i)}>
            <span className="set-result__top">
              <span className="set-result__label">{marked(r.label, query)}</span>
              <span className="set-result__where">{r.group && r.group !== r.label && r.group !== r.section ? `${r.section} · ${r.group}` : r.section}</span>
            </span>
            {r.hint && <span className="set-result__hint">{r.hint}</span>}
            {i === active && <CornerDownLeft className="set-result__enter" aria-hidden="true" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Goes to a setting picked in search: scrolls it into the middle and lights it up for a moment. */
export function useFocusSetting(section: SettingsSection, focus: string | null) {
  useEffect(() => {
    if (!focus) return;
    let tries = 0;
    let timer = 0;
    let found: Element | null = null;
    let lastTop = NaN;
    const find = () => {
      found = document.querySelector(`.settings__body [data-setting="${CSS.escape(focus)}"]`);
      // Cards above it may still be filling in; it is gone to once it has stopped moving.
      const top = found ? Math.round(found.getBoundingClientRect().top) : NaN;
      const settled = found && top === lastTop && !document.querySelector('.settings__body [aria-busy="true"]');
      lastTop = top;
      if (found && (settled || tries >= 39)) {
        const el = found as HTMLElement;
        el.scrollIntoView({ block: 'center', behavior: document.documentElement.dataset.motion === 'off' ? 'instant' : 'smooth' });
        el.classList.remove('is-found');
        void el.offsetWidth;
        el.classList.add('is-found');
        timer = window.setTimeout(() => {
          // A smooth scroll that was cut short (or never ran, in a background window) ends with a jump.
          const r = el.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'instant' });
          timer = window.setTimeout(() => el.classList.remove('is-found'), 1500);
        }, 700);
        // The mark has done its work; the address goes back to the section alone.
        history.replaceState(null, '', href('settings', { section }));
        return;
      }
      // Cards that load their data first appear a moment later.
      if (++tries < 40) timer = window.setTimeout(find, 75);
    };
    find();
    return () => {
      window.clearTimeout(timer);
      (found as Element | null)?.classList.remove('is-found');
    };
  }, [section, focus]);
}

/** Search text of a label: placeholders and extra spaces removed. */
export const strip = (s: string) => s.replace(/\{[^{}]*\}/g, '').replace(/\s+/g, ' ').trim();
