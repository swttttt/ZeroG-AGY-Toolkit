import { Check, ChevronsUpDown, Search, Type } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { FontFamilyInfo, FontsResponse } from '../../../src/shared/api';
import { Dialog } from '../components/dialog';
import { Field } from '../components/field';
import { ErrorState, SkeletonRows } from '../components/states';
import { Button, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { useResource, type Resource } from '../lib/resource';
import { fold } from './settings-index';

export type FontKind = 'sans' | 'code';
type Filter = 'all' | 'mono' | 'cjk';

/** What follows a picked family, for the characters it lacks. */
const FALLBACK: Record<FontKind, string> = { sans: 'system-ui, sans-serif', code: 'ui-monospace, monospace' };

/** Same rule as the server: font names, quotes, commas, hyphens, underscores and spaces only. */
export const validFont = (v: string) => v.length <= 200 && [...v].every((c) => c === ' ' || c === ',' || c === "'" || c === '"' || c === '-' || c === '_' || /[\p{L}\p{N}]/u.test(c));

/** The first family of a CSS font-family list, without its quotes. */
export function firstFamily(css: string): string {
  const m = css.trim().match(/^(?:"([^"]*)"|'([^']*)'|([^,]*))/);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

export const cssFor = (family: string, kind: FontKind) => `"${family}", ${FALLBACK[kind]}`;

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'cursive', 'fantasy']);

/**
 * The family a saved list amounts to: one family plus generic fallbacks is that family; a list naming
 * several real families is the user's own and stays as typed.
 */
/** Families of a typed-in list that are not among the installed fonts (generic names aside). */
export function missingFamilies(css: string, fonts: readonly FontFamilyInfo[]): string[] {
  const known = new Set<string>();
  for (const f of fonts) {
    known.add(f.family.toLowerCase());
    for (const n of Object.values(f.local ?? {})) known.add(n.toLowerCase());
  }
  return css
    .split(',')
    .map((p) => p.trim().replace(/^["']|["']$/g, '').trim())
    .filter((p) => p && !GENERIC.has(p.toLowerCase()) && !known.has(p.toLowerCase()));
}

export function singleFamily(css: string): string | null {
  const parts = css.split(',').map((p) => p.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean);
  if (!parts.length || GENERIC.has(parts[0]!.toLowerCase())) return null;
  return parts.slice(1).every((p) => GENERIC.has(p.toLowerCase())) ? parts[0]! : null;
}

/** Weights with a common name; any other weight is named after the nearest. */
const NAMED_WEIGHTS = [100, 200, 300, 350, 400, 500, 600, 700, 800, 900];
export function weightName(w: number): MessageKey {
  let best = 400;
  for (const n of NAMED_WEIGHTS) {
    const d = Math.abs(n - w) - Math.abs(best - w);
    if (d < 0 || (d === 0 && n > best)) best = n;
  }
  return `native.w${best}` as MessageKey;
}

/** Weights to offer when the font's own are unknown: Antigravity's variable font, or a typed-in list. */
const HOST_WEIGHTS = [300, 400, 450, 500];
const CUSTOM_WEIGHTS = [300, 400, 500, 600];

/** The family's name in the interface language when the font carries one. */
function shownName(f: FontFamilyInfo, locale: string): string {
  const local = f.local;
  if (!local) return f.family;
  if (local[locale]) return local[locale]!;
  if (locale.startsWith('zh')) return local[locale === 'zh-TW' ? 'zh-CN' : 'zh-TW'] ?? f.family;
  return f.family;
}

// A family the renderer cannot find by name draws in the fallback: the same width with two different
// fallbacks gives it away. Optical-size families of variable fonts are listed under every name the
// system might use, and only the names that resolve stay.
const PROBE_TEXT = 'mmmmmmmmmmlli WwQ@#永字八法あア한글';
let usable: { at: string; families: Set<string> } | null = null;

function useUsable(data: FontsResponse | undefined): Set<string> | null {
  const [set, setSet] = useState<Set<string> | null>(() => (data && usable?.at === data.scannedAt ? usable.families : null));
  useEffect(() => {
    if (!data) return;
    if (usable?.at === data.scannedAt) {
      setSet(usable.families);
      return;
    }
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) {
      setSet(new Set(data.fonts.map((f) => f.family)));
      return;
    }
    const width = (font: string) => {
      ctx.font = `40px ${font}`;
      return ctx.measureText(PROBE_TEXT).width;
    };
    const mono = width('monospace');
    const serif = width('serif');
    const found = new Set<string>();
    let i = 0;
    let timer = 0;
    // A slice at a time, so the dialog stays responsive on systems with hundreds of fonts.
    const step = () => {
      const end = Math.min(i + 24, data.fonts.length);
      for (; i < end; i++) {
        const q = `"${data.fonts[i]!.family}"`;
        if (width(`${q}, monospace`) !== mono || width(`${q}, serif`) !== serif) found.add(data.fonts[i]!.family);
      }
      if (i < data.fonts.length) timer = window.setTimeout(step, 0);
      else {
        usable = { at: data.scannedAt, families: found };
        setSet(found);
      }
    };
    step();
    return () => window.clearTimeout(timer);
  }, [data]);
  return set;
}

function matches(f: FontFamilyInfo, words: string[]): boolean {
  if (!words.length) return true;
  const hay = fold([f.family, ...Object.values(f.local ?? {})].join(' '));
  return words.every((w) => hay.includes(w));
}

interface Props {
  id: string;
  kind: FontKind;
  label: string;
  hint: string;
  /** The saved CSS font-family list; empty = Antigravity's. */
  value: string;
  /** Ordinary text weight (interface font only); 0 = Antigravity's. */
  weight?: number;
  disabled?: boolean;
  onSave: (next: { family: string; weight?: number }) => Promise<void>;
}

/** A setting row that shows the current font in its own face and opens the picker. */
export function FontField({ id, kind, label, hint, value, weight, disabled, onSave }: Props) {
  const { t, locale } = useI18n();
  const fonts = useResource<FontsResponse>('/api/fonts', { maxAgeMs: 5 * 60_000 });
  const [open, setOpen] = useState(false);
  const first = firstFamily(value);
  const known = value ? fonts.data?.fonts.find((f) => f.family === first) : undefined;
  const shown = !value ? t('native.fontDefault') : known ? shownName(known, locale) : first || value;
  return (
    <Field id={id} label={label} hint={hint}>
      <button type="button" className="font-pick" disabled={disabled} onClick={() => setOpen(true)} aria-haspopup="dialog" title={value || undefined}>
        <span className={`font-pick__name ${value ? '' : 'is-default'}`} style={value ? { fontFamily: value, fontWeight: kind === 'sans' ? weight || 400 : undefined } : undefined}>
          {shown}
        </span>
        {kind === 'sans' && !!weight && (
          <span className="font-pick__weight">
            {weight} · {t(weightName(weight))}
          </span>
        )}
        <ChevronsUpDown aria-hidden="true" />
      </button>
      {open && <FontDialog kind={kind} title={label} value={value} weight={weight ?? 0} fonts={fonts} onClose={() => setOpen(false)} onSave={onSave} />}
    </Field>
  );
}

interface DialogProps {
  kind: FontKind;
  title: string;
  value: string;
  weight: number;
  fonts: Resource<FontsResponse>;
  onClose: () => void;
  onSave: Props['onSave'];
}

/** '' = Antigravity's font; CUSTOM = the typed-in list; anything else is a family from the list. */
const CUSTOM = '\u0000custom';

function FontDialog({ kind, title, value, weight: savedWeight, fonts, onClose, onSave }: DialogProps) {
  const { t, locale } = useI18n();
  const data = fonts.data;
  const ok = useUsable(data);
  const list = useMemo(() => (data && ok ? data.fonts.filter((f) => ok.has(f.family) && validFont(f.family)) : null), [data, ok]);
  const hidden = data && ok ? data.fonts.length - (list?.length ?? 0) : 0;

  const savedFamily = singleFamily(value) ?? '';
  const savedIsListed = !!savedFamily && !!list?.some((f) => f.family === savedFamily);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(kind === 'code' ? 'mono' : 'all');
  const [pick, setPick] = useState<string | null>(null);
  const [custom, setCustom] = useState(value);
  const [weight, setWeight] = useState(savedWeight);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  // The saved choice, once the list is known: a family from the list, the typed-in list, or Antigravity's.
  const current = pick ?? (!value ? '' : savedIsListed ? savedFamily : CUSTOM);

  const searching = query.trim() !== '';
  const rows = useMemo(() => {
    if (!list) return [];
    const words = fold(query).split(/\s+/).filter(Boolean);
    return list.filter((f) => (filter === 'mono' ? f.mono : filter === 'cjk' ? f.cjk : true) && matches(f, words));
  }, [list, filter, query]);
  // Antigravity's own font leads the list, except while searching.
  const keys = useMemo(() => [...(searching ? [] : ['']), ...rows.map((f) => f.family)], [rows, searching]);
  const byFamily = useMemo(() => new Map((list ?? []).map((f) => [f.family, f])), [list]);
  const info = current && current !== CUSTOM ? byFamily.get(current) : undefined;

  const weights = kind === 'code' ? [] : info ? info.weights.filter((w) => w >= 100 && w <= 900) : current === '' ? HOST_WEIGHTS : CUSTOM_WEIGHTS;
  const choose = (key: string) => {
    setPick(key);
    const next = key && key !== CUSTOM ? byFamily.get(key)?.weights ?? [] : key === '' ? HOST_WEIGHTS : CUSTOM_WEIGHTS;
    if (weight && !next.includes(weight)) setWeight(0);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the list changes with the search, so the current font is scrolled into view again
  useEffect(() => {
    listRef.current?.querySelector(`[data-key="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [current, keys]);

  const customOk = validFont(custom.trim()) && custom.trim() !== '';
  const missing = customOk && data ? missingFamilies(custom, data.fonts) : [];
  const css = current === '' ? '' : current === CUSTOM ? (customOk ? custom.trim() : '') : cssFor(current, kind);
  const canApply = current !== CUSTOM || customOk;
  const savedKey = !value ? '' : savedIsListed ? savedFamily : CUSTOM;

  const apply = async () => {
    if (!canApply) return;
    if (css === value && (kind === 'code' || weight === savedWeight)) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await onSave(kind === 'code' ? { family: css } : { family: css, weight });
      onClose();
    } catch {
      setBusy(false);
    }
  };

  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!keys.length) return;
      const at = keys.indexOf(current);
      const next = at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : -1) + keys.length) % keys.length;
      choose(keys[next]!);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void apply();
    }
  };

  const tags = (f: FontFamilyInfo) => {
    const out: string[] = [];
    const name = shownName(f, locale);
    if (name !== f.family) out.push(f.family);
    if (f.mono) out.push(t('native.fontMono'));
    if (f.cjk) out.push(t('native.fontCjk'));
    out.push(f.variable ? t('native.fontVariable', { min: f.variable[0], max: f.variable[1] }) : t('native.fontWeights', { n: f.weights.length }));
    return out.join(' · ');
  };

  const previewWeight = kind === 'sans' ? weight || (current === '' ? undefined : 400) : undefined;
  const loading = !list && !fonts.error;

  return (
    <Dialog
      open
      wide
      className="dialog--font"
      title={title}
      onClose={onClose}
      footer={
        <>
          <span className="fontpick__note">
            {hidden > 0 && t('native.fontHidden', { n: hidden })}
            {data?.platform === 'darwin' && ` ${t('native.fontMacNote')}`}
          </span>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={!canApply || loading} onClick={() => void apply()}>
            {t('native.fontUse')}
          </Button>
        </>
      }
    >
      <div className="fontpick">
        <div className="fontpick__bar">
          <label className="search">
            <Search />
            <input
              className="input"
              type="search"
              autoFocus
              value={query}
              placeholder={t('native.fontSearch', { n: list?.length ?? 0 })}
              aria-label={t('native.fontSearch', { n: list?.length ?? 0 })}
              role="combobox"
              aria-expanded="true"
              aria-controls="fontpick-list"
              aria-activedescendant={keys.includes(current) ? `fp-${keys.indexOf(current)}` : undefined}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKey}
            />
          </label>
          <Segmented
            value={filter}
            onChange={setFilter}
            label={t('native.fontFilter')}
            options={[
              { value: 'all', label: t('native.fontAll') },
              { value: 'mono', label: t('native.fontMono') },
              { value: 'cjk', label: t('native.fontCjk') },
            ]}
          />
        </div>

        <div className="fontpick__main">
          {fonts.error ? (
            <div className="fontpick__list fontpick__list--state">
              <ErrorState error={fonts.error} onRetry={fonts.reload} compact />
            </div>
          ) : loading ? (
            <div className="fontpick__list fontpick__list--state" aria-busy="true">
              <SkeletonRows rows={8} gap={14} />
            </div>
          ) : (
            <ul className="fontpick__list" id="fontpick-list" role="listbox" aria-label={title} ref={listRef}>
              {keys.map((key, i) => {
                const f = key ? byFamily.get(key)! : null;
                const saved = key === savedKey;
                return (
                  <li key={key || 'default'} role="option" id={`fp-${i}`} aria-selected={key === current} data-key={key}>
                    <button type="button" tabIndex={-1} className={`fontpick__row ${key === current ? 'is-active' : ''}`} onClick={() => choose(key)} onDoubleClick={() => void apply()}>
                      {f ? (
                        <>
                          <span className="fontpick__face" style={{ fontFamily: cssFor(f.family, kind) }}>
                            {shownName(f, locale)}
                          </span>
                          <span className="fontpick__meta">{tags(f)}</span>
                        </>
                      ) : (
                        <>
                          <span className="fontpick__face fontpick__face--host">{t('native.fontDefault')}</span>
                          <span className="fontpick__meta">{t('native.fontDefaultHint')}</span>
                        </>
                      )}
                      {saved && <Check className="fontpick__saved" aria-label={t('native.fontSaved')} />}
                    </button>
                  </li>
                );
              })}
              {!keys.length && <li className="fontpick__empty">{t('native.fontNone', { q: query.trim() })}</li>}
            </ul>
          )}

          <div className="fontpick__preview">
            {!list ? (
              <div className="fontpick__specimen" aria-busy={!fonts.error}>
                {!fonts.error && <SkeletonRows rows={4} gap={14} />}
              </div>
            ) : current === '' ? (
              <div className="fontpick__host">
                <Type aria-hidden="true" />
                <p className="fontpick__host-title">{t('native.fontDefault')}</p>
                <p>{t(kind === 'code' ? 'native.fontHostCode' : 'native.fontHostSans')}</p>
              </div>
            ) : (
              <div className="fontpick__specimen" style={{ fontFamily: css || undefined, fontWeight: previewWeight }} aria-hidden="true">
                <div className="fontpick__glyphs">{kind === 'code' ? '{ 0O 1lI }' : t('native.fontGlyphs')}</div>
                <p className="fontpick__sample">{t('native.fontSample')}</p>
                {kind === 'code' ? (
                  <pre className="fontpick__code">{'let sum = xs.reduce((a, b) => a + b);\n// 0O 1lI != => -> === <=\nif (sum >= 1_000) return "1k+";'}</pre>
                ) : (
                  <p className="fontpick__styles">
                    0123456789 <b>{t('native.fontBold')}</b> <i>{t('native.fontItalic')}</i>
                  </p>
                )}
              </div>
            )}
            {kind === 'sans' && (
              <div className="fontpick__weightrow">
                <span className="fontpick__label">{t('native.fontWeight')}</span>
                <div className="fontpick__weights" role="group" aria-label={t('native.fontWeight')}>
                  {[0, ...weights].map((w) => (
                    <button
                      key={w}
                      type="button"
                      className="fontpick__weight"
                      aria-pressed={w === weight}
                      onClick={() => setWeight(w)}
                      title={w ? t(weightName(w)) : undefined}
                      aria-label={w ? `${w} ${t(weightName(w))}` : t('native.fontWeightDefault')}
                    >
                      {w ? w : t('native.fontWeightDefault')}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <details className="fontpick__custom" open={current === CUSTOM}>
              <summary>{t('native.fontCustom')}</summary>
              <input
                className={`input input--sm ${custom.trim() && !customOk ? 'is-invalid' : ''}`}
                value={custom}
                maxLength={200}
                spellCheck={false}
                placeholder={kind === 'code' ? '"JetBrains Mono", Consolas, monospace' : '"HarmonyOS Sans SC", sans-serif'}
                aria-label={t('native.fontCustom')}
                aria-invalid={!!custom.trim() && !customOk}
                onChange={(e) => {
                  setCustom(e.target.value);
                  setPick(CUSTOM);
                }}
                onKeyDown={(e) => e.key === 'Enter' && void apply()}
              />
              <span className={`fontpick__hint ${custom.trim() && !customOk ? 'is-bad' : ''}`}>
                {custom.trim() && !customOk ? t('native.fontInvalid') : missing.length ? t('native.fontMissing', { names: missing.join(', ') }) : t('native.fontCustomHint')}
              </span>
            </details>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
