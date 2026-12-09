import { Info, Keyboard, LayoutPanelTop, Palette, RotateCcw, ShieldAlert, Sparkles, Type, X } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  CONTEXT_TARGETS,
  DEFAULT_NATIVE_SHORTCUTS,
  NATIVE_KEY_ACTIONS,
  SIDEBAR_PROJECT_LIMITS,
  STALL_ALERT_SECS,
  type NativeKeyAction,
  type NativeStatus,
  type NativeThemePreset,
  type NativeUi,
} from '../../../src/shared/api';
import { createCometEngine, EFFECT_PALETTES, EFFECT_SPEED_MAX, EFFECT_SPEED_MIN, type EffectPalette } from '../../../src/shared/comet';
import { EffectPreview } from '../components/EffectPreview';
import { fromEvent, needsModifier, shortcutConflicts, shortcutParts } from '../../../src/shared/shortcuts';
import { Field } from '../components/field';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useToast } from '../lib/toast';
import { FontField } from './font-picker';
import { NATIVE_COMPONENTS, OV_PARTS, type NativeComponent } from './settings-index';

type Component = NativeComponent;
const COMPONENTS = NATIVE_COMPONENTS;

/** Which component each kind of element in Antigravity's window belongs to. */
const MOUNTED: Record<string, Component> = { input: 'inputBar', 'input-r': 'inputBar', ov: 'overview', 'ov-task': 'overview', 'ov-sub': 'overview', glow: 'runGlow', rowglow: 'rowGlow', phase: 'phaseOrb', footer: 'footer', row: 'sidebar', group: 'sidebar', turn: 'turnSummary', reply: 'replyStats', halo: 'quotaHalo', rail: 'turnRail', mq: 'modelQuota', qa: 'quickActions', today: 'todayUsage', pal: 'palette' };
const FONT_SIZES = [0, 13, 14, 15, 16, 17, 18];
const RADIUS_CHOICES = [-1, 0, 4, 8, 12, 16];
const THEME_PRESETS: readonly { id: NativeThemePreset; swatch: string }[] = [
  { id: 'native', swatch: 'linear-gradient(135deg, #27272a 50%, #f4f4f5 50%)' },
  { id: 'oled', swatch: '#000000' },
  { id: 'grayscale', swatch: 'linear-gradient(135deg, #18181b 50%, #71717a 50%)' },
  { id: 'nord', swatch: 'linear-gradient(135deg, #2e3440 50%, #88c0d0 50%)' },
  { id: 'warm', swatch: 'linear-gradient(135deg, #1c1917 50%, #f59e0b 50%)' },
];

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : String(error));

function Keys({ value, mac }: { value: string; mac: boolean }) {
  return (
    <span className="native-keys">
      {shortcutParts(value, mac).map((p, i) => (
        <kbd className="kbd" key={i}>
          {p}
        </kbd>
      ))}
    </span>
  );
}

function ShortcutRow({ action, value, mac, conflict, onChange }: { action: NativeKeyAction; value: string; mac: boolean; conflict?: string; onChange: (v: string) => Promise<void> }) {
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = t(`native.k_${action}` as MessageKey);

  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    if (plain && e.key === 'Escape') {
      setRecording(false);
      setProblem(null);
      return;
    }
    const v = fromEvent(e.nativeEvent, mac);
    if (v === null) {
      // A lone modifier: keep listening for the rest of the combination.
      if (!['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'].includes(e.key)) setProblem(t('native.keyUnsupported'));
      return;
    }
    if (needsModifier(v)) {
      setProblem(t('native.keyNeedsMod'));
      return;
    }
    setProblem(null);
    setRecording(false);
    void onChange(v);
  };

  const conflictText = conflict === 'host' ? t('native.keyConflictHost') : conflict ? t('native.keyConflictWith', { action: t(`native.k_${conflict}` as MessageKey) }) : null;
  return (
    <li className="native-key" data-setting={`nativeUi.shortcuts.${action}`}>
      <div className="native-key__main">
        <span>{label}</span>
        {(problem || conflictText) && (
          <span className={`native-key__note ${problem ? 'is-bad' : 'is-warn'}`} role={problem ? 'alert' : undefined}>
            {problem ?? conflictText}
          </span>
        )}
      </div>
      <button
        type="button"
        className={`native-key__rec ${recording ? 'is-recording' : ''}`}
        onClick={() => {
          setRecording(!recording);
          setProblem(null);
        }}
        onKeyDown={onKey}
        onBlur={() => setRecording(false)}
        aria-label={`${label}: ${recording ? t('native.keyRecording') : value ? shortcutParts(value, mac).join(' ') : t('native.keyNone')}`}
        title={recording ? t('native.keyRecording') : t('native.keyRecord')}
      >
        {recording ? <span className="native-key__hint">{t('native.keyRecording')}</span> : value ? <Keys value={value} mac={mac} /> : <span className="subtle">{t('native.keyNone')}</span>}
      </button>
      <Button size="sm" variant="ghost" iconOnly icon={X} aria-label={t('native.keyClear')} title={t('native.keyClear')} disabled={!value} onClick={() => void onChange('')} />
    </li>
  );
}

/** Strength, colours and speed of the running effects, over a live miniature of Antigravity's window. */
function MotionSection({ ui, loaded, theme, save }: { ui: NativeUi; loaded: boolean; theme: string; save: (patch: Partial<NativeUi>) => Promise<void> }) {
  const { t } = useI18n();
  const [state, setState] = useState<'running' | 'waiting'>('running');
  const [speed, setSpeed] = useState(ui.effectSpeed);
  useEffect(() => setSpeed(ui.effectSpeed), [ui.effectSpeed]);
  // The slider moves the preview at once; the setting is saved once you stop dragging.
  // biome-ignore lint/correctness/useExhaustiveDependencies: saves when the slider moves; a new save() or saved speed must not save again
  useEffect(() => {
    if (speed === ui.effectSpeed) return;
    const id = setTimeout(() => void save({ effectSpeed: speed }).catch(() => setSpeed(ui.effectSpeed)), 350);
    return () => clearTimeout(id);
  }, [speed]);
  const swatches = useMemo(() => {
    const e = createCometEngine();
    const out = Object.fromEntries(EFFECT_PALETTES.map((p) => [p, e.swatch(p)])) as Record<EffectPalette, string>;
    e.dispose();
    return out;
  }, []);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = !ui.runGlow && !ui.rowGlow;
  const pick = (p: EffectPalette) => {
    if (p !== ui.effectPalette) void save({ effectPalette: p }).catch(() => {});
  };
  const onPalKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = EFFECT_PALETTES.indexOf(ui.effectPalette);
    const next = EFFECT_PALETTES[(i + step + EFFECT_PALETTES.length) % EFFECT_PALETTES.length]!;
    pick(next);
    (e.currentTarget.querySelector(`[data-p="${next}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <>
      <h3 className="native-sub">
        <Sparkles />
        {t('native.motionTitle')}
      </h3>
      <div className="fx-scope">
        <div className="fx-head">
          <span className="subtle">{t('native.fxPreview')}</span>
          <Segmented<'running' | 'waiting'>
            value={state}
            onChange={setState}
            label={t('native.fxPreview')}
            options={[
              { value: 'running', label: t('native.fxRunning') },
              { value: 'waiting', label: t('native.fxWaiting') },
            ]}
          />
        </div>
        <EffectPreview
          level={ui.effectLevel}
          palette={ui.effectPalette}
          speed={speed}
          state={state}
          ring={ui.runGlow}
          row={ui.rowGlow}
          theme={theme}
          labels={{ input: t('native.fxDemoInput'), row: t('native.fxDemoRow'), other: t('native.fxDemoOther'), model: 'Gemini', meta: state === 'waiting' ? '0:42' : '1:08' }}
        />
        {(off || reduced) && (
          <p className="fx-note subtle" role="status">
            {off ? t('native.fxOff') : t('native.fxReduced')}
          </p>
        )}
        <Field id="nativeUi.effectLevel" label={t('native.fxLevel')} hint={t('native.fxLevelHint')}>
          <Segmented<NativeUi['effectLevel']>
            value={ui.effectLevel}
            onChange={(v) => void save({ effectLevel: v }).catch(() => {})}
            label={t('native.fxLevel')}
            options={[
              { value: 'light', label: t('native.fxLight') },
              { value: 'standard', label: t('native.fxStandard') },
              { value: 'bold', label: t('native.fxBold') },
            ]}
          />
        </Field>
        <Field id="nativeUi.effectPalette" label={t('native.fxPalette')} hint={t('native.fxPaletteHint')}>
          <div className="fx-pals" role="radiogroup" aria-label={t('native.fxPalette')} onKeyDown={onPalKey}>
            {EFFECT_PALETTES.map((p) => {
              const on = p === ui.effectPalette;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  data-p={p}
                  className={`fx-pal ${on ? 'is-on' : ''}`}
                  disabled={!loaded}
                  onClick={() => pick(p)}
                >
                  <span className="fx-pal__dot" style={{ background: swatches[p] }} />
                  <span>{t(`native.pal_${p}` as MessageKey)}</span>
                </button>
              );
            })}
          </div>
        </Field>
        <Field id="nativeUi.effectSpeed" label={t('native.fxSpeed')} hint={t('native.fxSpeedHint')}>
          <div className="fx-speed">
            <input
              type="range"
              min={EFFECT_SPEED_MIN}
              max={EFFECT_SPEED_MAX}
              step={10}
              value={speed}
              disabled={!loaded}
              aria-label={t('native.fxSpeed')}
              aria-valuetext={t('native.fxSpeedValue', { n: speed })}
              style={{ '--fill': `${((speed - EFFECT_SPEED_MIN) / (EFFECT_SPEED_MAX - EFFECT_SPEED_MIN)) * 100}%` } as CSSProperties}
              onChange={(e) => setSpeed(Number(e.target.value))}
            />
            <span className="num fx-speed__v">{t('native.fxSpeedValue', { n: speed })}</span>
          </div>
        </Field>
      </div>
    </>
  );
}

/** Settings → 原生界面 → the components ZeroG adds to Antigravity's own window. */
export function EnhanceCard({ s }: { s: NativeStatus }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings, loaded, update, resolvedTheme } = usePrefs();
  const ui = settings.nativeUi;
  const mac = s.platform === 'darwin';

  const save = async (patch: Partial<NativeUi>) => {
    try {
      await update({ nativeUi: { ...ui, ...patch } });
    } catch (error) {
      toast(t('native.actionFailed', { error: errorText(error) }), 'bad');
      throw error;
    }
  };
  const [cssDraft, setCssDraft] = useState(ui.customCss);
  useEffect(() => setCssDraft(ui.customCss), [ui.customCss]);
  const setKey = (action: NativeKeyAction, value: string) => save({ shortcuts: { ...ui.shortcuts, [action]: value } }).catch(() => {});

  const windows = s.windows.filter((w) => w.enhance);
  const live = windows.filter((w) => w.enhance?.active);
  const mounted = new Set(windows.flatMap((w) => (w.enhance?.mounted ?? []).map((k) => MOUNTED[k]).filter((c): c is Component => !!c)));
  const busy = windows.reduce((n, w) => n + (w.enhance?.busyMs ?? 0), 0);
  const longest = windows.reduce((n, w) => Math.max(n, w.enhance?.maxMs ?? 0), 0);
  const tripped = windows.map((w) => w.enhance?.tripped).find((x) => !!x);
  const conflict = s.windows.map((w) => w.conflict).find((x): x is string => !!x);
  const anyOn = s.enhance.enabled;
  const conflicts = shortcutConflicts(ui.shortcuts, mac, s.enhance.hostKeys);
  const changedKeys = NATIVE_KEY_ACTIONS.some((a) => ui.shortcuts[a] !== DEFAULT_NATIVE_SHORTCUTS[a]);

  let notice: { tone: 'info' | 'warn'; text: string } | null = null;
  if (s.safeMode) notice = { tone: 'warn', text: t('native.safeMode') };
  else if (conflict) notice = { tone: 'warn', text: t('native.conflictNotice', { name: conflict }) };
  else if (anyOn && s.endpoint.state !== 'ok') notice = { tone: 'info', text: t('native.enhanceNeedPort') };
  else if (tripped) notice = { tone: 'warn', text: t('native.enhanceTripped', { error: tripped }) };

  return (
    <Card title={t('native.enhanceTitle')} icon={LayoutPanelTop} className="mt" actions={<Badge tone="accent">{t('native.experimental')}</Badge>}>
      <p className="native-intro">{t('native.enhanceIntro')}</p>
      {notice && (
        <div className={`callout ${notice.tone === 'warn' ? 'callout--warn' : ''} native-notice`} role="status">
          {notice.tone === 'warn' ? <ShieldAlert /> : <Info />}
          <p>{notice.text}</p>
        </div>
      )}
      <dl className="kv kv--wide native-kv">
        <div className="kv__row">
          <dt>{t('native.enhanceState')}</dt>
          <dd className="native-kv__line">
            {!anyOn ? (
              <Badge>{t('native.enhanceAllOff')}</Badge>
            ) : live.length ? (
              <Badge tone="ok">{t('native.enhanceLive', { n: fmt.num(live.length) })}</Badge>
            ) : (
              <Badge>{t('native.enhanceIdle')}</Badge>
            )}
            {mounted.size > 0 && <span className="subtle">{t('native.enhanceShowing', { list: COMPONENTS.filter((c) => mounted.has(c)).map((c) => t(`native.c_${c}` as MessageKey)).join(t('native.listSep')) })}</span>}
          </dd>
        </div>
        {windows.length > 0 && (
          <div className="kv__row">
            <dt>{t('native.cost')}</dt>
            <dd className="num">{t('native.costValue', { total: fmt.ms(busy), max: fmt.ms(longest) })}</dd>
          </div>
        )}
      </dl>

      <h3 className="native-sub">{t('native.components')}</h3>
      <ul className="native-components">
        {COMPONENTS.map((c) => (
          <li key={c} data-setting={`nativeUi.${c}`}>
            <label className="check">
              <input type="checkbox" checked={ui[c]} disabled={!loaded} onChange={(e) => void save({ [c]: e.target.checked }).catch(() => {})} />
              <span className="native-components__text">
                <span>{t(`native.c_${c}` as MessageKey)}</span>
                <span className="subtle">{t(`native.c_${c}Hint` as MessageKey)}</span>
              </span>
            </label>
            {c === 'inputBar' && ui.inputBar && (
              <div className="native-components__opt native-components__subs">
                <div className="native-opt-row" data-setting="nativeUi.contextTarget">
                  <span className="native-components__text">
                    <span>{t('native.contextTarget')}</span>
                    <span className="subtle">{t('native.contextTargetHint')}</span>
                  </span>
                  <Segmented<string>
                    value={String(ui.contextTarget)}
                    onChange={(v) => void save({ contextTarget: Number(v) }).catch(() => {})}
                    label={t('native.contextTarget')}
                    options={CONTEXT_TARGETS.map((n) => ({ value: String(n), label: n === 0 ? t('native.targetAuto') : n === 1_000_000 ? '1M' : `${n / 1000}K` }))}
                  />
                </div>
                <div className="native-opt-row" data-setting="nativeUi.stallAlertSec">
                  <span className="native-components__text">
                    <span>{t('native.stallAlertSec')}</span>
                    <span className="subtle">{t('native.stallAlertSecHint')}</span>
                  </span>
                  <select
                    className="select select--sm"
                    value={ui.stallAlertSec}
                    disabled={!loaded}
                    aria-label={t('native.stallAlertSec')}
                    onChange={(e) => void save({ stallAlertSec: Number(e.target.value) }).catch(() => {})}
                  >
                    {STALL_ALERT_SECS.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec === 0 ? t('native.off') : `${sec}s`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {c === 'sidebar' && ui.sidebar && (
              <div className="native-components__opt native-components__subs">
                <label className="check" data-setting="nativeUi.sidebarDate">
                  <input type="checkbox" checked={ui.sidebarDate} disabled={!loaded} onChange={(e) => void save({ sidebarDate: e.target.checked }).catch(() => {})} />
                  <span className="native-components__text">
                    <span>{t('native.sidebarDate')}</span>
                    <span className="subtle">{t('native.sidebarDateHint')}</span>
                  </span>
                </label>
                <label className="check" data-setting="nativeUi.sidebarActiveGroup">
                  <input type="checkbox" checked={ui.sidebarActiveGroup} disabled={!loaded} onChange={(e) => void save({ sidebarActiveGroup: e.target.checked }).catch(() => {})} />
                  <span className="native-components__text">
                    <span>{t('native.sidebarActiveGroup')}</span>
                    <span className="subtle">{t('native.sidebarActiveGroupHint')}</span>
                  </span>
                </label>
                <div className="native-opt-row" data-setting="nativeUi.sidebarProjectLimit">
                  <span className="native-components__text">
                    <span>{t('native.sidebarProjectLimit')}</span>
                    <span className="subtle">{t('native.sidebarProjectLimitHint')}</span>
                  </span>
                  <select
                    className="select select--sm"
                    value={ui.sidebarProjectLimit}
                    disabled={!loaded}
                    aria-label={t('native.sidebarProjectLimit')}
                    onChange={(e) => void save({ sidebarProjectLimit: Number(e.target.value) }).catch(() => {})}
                  >
                    {SIDEBAR_PROJECT_LIMITS.map((n) => (
                      <option key={n} value={n}>
                        {n === 0 ? t('native.limitAll') : String(n)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {c === 'overview' && ui.overview && (
              <div className="native-components__opt native-components__subs">
                {OV_PARTS.map((p) => (
                  <label key={p} className="check" data-setting={`nativeUi.${p}`}>
                    <input type="checkbox" checked={ui[p]} disabled={!loaded} onChange={(e) => void save({ [p]: e.target.checked }).catch(() => {})} />
                    <span className="native-components__text">
                      <span>{t(`native.${p}` as MessageKey)}</span>
                      <span className="subtle">{t(`native.${p}Hint` as MessageKey)}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {c === 'rowGlow' && ui.rowGlow && (
              <div className="native-components__opt native-components__subs">
                <label className="check" data-setting="nativeUi.rowGlowHideSpinner">
                  <input type="checkbox" checked={ui.rowGlowHideSpinner} disabled={!loaded} onChange={(e) => void save({ rowGlowHideSpinner: e.target.checked }).catch(() => {})} />
                  <span className="native-components__text">
                    <span>{t('native.rowGlowHideSpinner')}</span>
                    <span className="subtle">{t('native.rowGlowHideSpinnerHint')}</span>
                  </span>
                </label>
              </div>
            )}
            {c === 'quotaHalo' && ui.quotaHalo && (
              <div className="native-components__opt" data-setting="nativeUi.haloRings">
                <Segmented<NativeUi['haloRings']>
                  value={ui.haloRings}
                  onChange={(v) => void save({ haloRings: v }).catch(() => {})}
                  label={t('native.haloRings')}
                  options={[
                    { value: 'one', label: t('native.haloOne') },
                    { value: 'two', label: t('native.haloTwo') },
                  ]}
                />
                <span className="subtle">{t('native.haloRingsHint')}</span>
              </div>
            )}
          </li>
        ))}
      </ul>

      <MotionSection ui={ui} loaded={loaded} theme={resolvedTheme} save={save} />

      <h3 className="native-sub">
        <Type />
        {t('native.typography')}
      </h3>
      <Field id="nativeUi.density" label={t('native.density')} hint={t('native.densityHint')}>
        <Segmented<NativeUi['density']>
          value={ui.density}
          onChange={(v) => void save({ density: v }).catch(() => {})}
          label={t('native.density')}
          options={[
            { value: 'native', label: t('native.densityNative') },
            { value: 'compact', label: t('native.densityCompact') },
          ]}
        />
      </Field>
      <Field id="nativeUi.userMessage" label={t('native.userMessage')} hint={t('native.userMessageHint')}>
        <Segmented<NativeUi['userMessage']>
          value={ui.userMessage}
          onChange={(v) => void save({ userMessage: v }).catch(() => {})}
          label={t('native.userMessage')}
          options={[
            { value: 'native', label: t('native.umNative') },
            { value: 'accent', label: t('native.umAccent') },
            { value: 'wide', label: t('native.umWide') },
          ]}
        />
      </Field>
      <Field id="nativeUi.fontSize" label={t('native.fontSize')} hint={t('native.fontSizeHint')}>
        <select className="select select--sm" value={ui.fontSize} disabled={!loaded} onChange={(e) => void save({ fontSize: Number(e.target.value) }).catch(() => {})} aria-label={t('native.fontSize')}>
          {FONT_SIZES.map((n) => (
            <option key={n} value={n}>
              {n === 0 ? t('native.fontDefault') : `${n} px`}
            </option>
          ))}
        </select>
      </Field>
      <FontField
        id="nativeUi.fontFamily"
        kind="sans"
        label={t('native.fontFamily')}
        hint={t('native.fontFamilyHint')}
        value={ui.fontFamily}
        weight={ui.fontWeight}
        disabled={!loaded}
        onSave={({ family, weight }) => save({ fontFamily: family, fontWeight: weight ?? 0 })}
      />
      <FontField id="nativeUi.codeFont" kind="code" label={t('native.codeFont')} hint={t('native.codeFontHint')} value={ui.codeFont} disabled={!loaded} onSave={({ family }) => save({ codeFont: family })} />

      <h3 className="native-sub">
        <Palette />
        {t('native.themeTitle')}
      </h3>
      <Field id="nativeUi.themePreset" label={t('native.themePreset')} hint={t('native.themePresetHint')}>
        <div className="fx-pals" role="radiogroup" aria-label={t('native.themePreset')}>
          {THEME_PRESETS.map((p) => {
            const on = p.id === ui.themePreset;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`fx-pal ${on ? 'is-on' : ''}`}
                disabled={!loaded}
                onClick={() => void save({ themePreset: p.id }).catch(() => {})}
              >
                <span className="fx-pal__dot" style={{ background: p.swatch }} />
                <span>{t(`native.tp_${p.id}` as MessageKey)}</span>
              </button>
            );
          })}
        </div>
      </Field>
      <Field id="nativeUi.accentColor" label={t('native.accentColor')} hint={t('native.accentColorHint')}>
        <div className="native-buttons">
          <input
            type="color"
            value={ui.accentColor || '#3b82f6'}
            disabled={!loaded}
            aria-label={t('native.accentColor')}
            onChange={(e) => void save({ accentColor: e.target.value }).catch(() => {})}
            style={{ width: '34px', height: '28px', padding: '2px', borderRadius: '6px', border: '1px solid var(--line-2)', background: 'transparent', cursor: 'pointer' }}
          />
          <span className="mono subtle">{ui.accentColor || t('native.fontDefault')}</span>
          {ui.accentColor && (
            <Button size="sm" variant="ghost" onClick={() => void save({ accentColor: '' }).catch(() => {})}>
              {t('native.keyClear')}
            </Button>
          )}
        </div>
      </Field>
      <Field id="nativeUi.borderRadius" label={t('native.borderRadius')} hint={t('native.borderRadiusHint')}>
        <select
          className="select select--sm"
          value={ui.borderRadius}
          disabled={!loaded}
          aria-label={t('native.borderRadius')}
          onChange={(e) => void save({ borderRadius: Number(e.target.value) }).catch(() => {})}
        >
          {RADIUS_CHOICES.map((r) => (
            <option key={r} value={r}>
              {r < 0 ? t('native.fontDefault') : `${r} px`}
            </option>
          ))}
        </select>
      </Field>
      <Field id="nativeUi.customCss" label={t('native.customCss')} hint={t('native.customCssHint')}>
        <div className="custom-css-box">
          <textarea
            className="input mono custom-css-box__area"
            rows={5}
            value={cssDraft}
            disabled={!loaded}
            placeholder={t('native.customCssPlaceholder')}
            onChange={(e) => setCssDraft(e.target.value)}
          />
          <div className="native-buttons">
            <Button
              size="sm"
              variant="primary"
              disabled={!loaded || cssDraft === ui.customCss}
              onClick={() =>
                void save({ customCss: cssDraft })
                  .then(() => toast(t('native.customCssSaved'), 'ok'))
                  .catch(() => {})
              }
            >
              {t('native.customCssApply')}
            </Button>
            {ui.customCss && (
              <Button
                size="sm"
                variant="ghost"
                disabled={!loaded}
                onClick={() => {
                  setCssDraft('');
                  void save({ customCss: '' }).catch(() => {});
                }}
              >
                {t('native.keyClear')}
              </Button>
            )}
          </div>
        </div>
      </Field>

      <h3 className="native-sub">
        <Keyboard />
        {t('native.keysTitle')}
        <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!changedKeys || !loaded} onClick={() => void save({ shortcuts: { ...DEFAULT_NATIVE_SHORTCUTS } }).catch(() => {})} className="native-sub__action">
          {t('native.keyReset')}
        </Button>
      </h3>
      <p className="native-intro subtle">{t('native.keysHint')}</p>
      <ul className="native-keylist">
        {NATIVE_KEY_ACTIONS.map((a) => (
          <ShortcutRow key={a} action={a} value={ui.shortcuts[a]} mac={mac} conflict={conflicts[a]?.with} onChange={(v) => setKey(a, v)} />
        ))}
      </ul>
    </Card>
  );
}
