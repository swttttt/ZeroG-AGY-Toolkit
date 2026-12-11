import { Activity, ArrowUpCircle, Bell, BellRing, Bot, CircleCheck, CircleDashed, CircleX, CornerDownLeft, Download, Globe, Info, Languages, Lock, Palette, Plus, Puzzle, Receipt, Search, Sparkles, Stethoscope, Trash2, TriangleAlert, type LucideIcon, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { LOCALES, type Density, type CompatReport, type DiagnosticsResponse, type MetaResponse, type PerfReport, type MotionMode, type PriceRule, type SystemNotify, type SystemNotifyResult, type SystemNotifyTestResponse, type TaskNotify, type ThemeMode, type UsageReport } from '../../../src/shared/api';
import { Field } from '../components/field';
import { download, postJson } from '../lib/api';
import { Sparkline } from '../charts/charts';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Segmented, Stat } from '../components/ui';
import { LOCALE_NAMES, useI18n, type MessageKey } from '../i18n';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { href, navigate, type Route } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';
import { NativeSettings } from './NativeSettings';
import { ProxyCard } from './settings-proxy';
import { AiSettingsCard } from './settings-ai';
import { CurrencyCard, PricingSourceCard } from './settings-pricing';
import { BackupCard } from './settings-backup';
import { AgentSettings } from './settings-agent';
import { fold, searchSettings, SETTINGS_INDEX, SETTINGS_SECTIONS, type SettingEntry } from './settings-index';
import { RemoteDataCard, ShareCard } from './settings-share';
import { UpdateHistoryCard, UpdateSettingsCard, UpdateStatusCard, UpdateSummary } from './Updates';

const SECTIONS = SETTINGS_SECTIONS;
type Section = (typeof SECTIONS)[number];
const SECTION_ICON: Record<Section, LucideIcon> = { appearance: Palette, native: Languages, network: Globe, ai: Sparkles, agent: Bot, pricing: Receipt, privacy: Lock, updates: ArrowUpCircle, diagnostics: Stethoscope, about: Info };

function Appearance() {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const save = (patch: Parameters<typeof update>[0]) => void update(patch).catch(() => {});
  return (
    <>
    <Card title={t('settings.appearance')} icon={Palette}>
      <Field id="language" label={t('settings.language')} hint={t('settings.languageHint')}>
        <select
          className="select"
          value={settings.languageFollowsSystem ? 'system' : settings.language}
          onChange={(e) => save(e.target.value === 'system' ? { languageFollowsSystem: true } : { language: e.target.value as (typeof LOCALES)[number], languageFollowsSystem: false })}
          aria-label={t('settings.language')}
        >
          <option value="system">{settings.languageFollowsSystem ? t('settings.languageSystemNow', { language: LOCALE_NAMES[settings.language] }) : t('settings.languageSystem')}</option>
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {LOCALE_NAMES[l]}
            </option>
          ))}
        </select>
      </Field>
      <Field id="theme" label={t('settings.theme')} hint={t('settings.themeHint')}>
        <Segmented<ThemeMode>
          value={settings.theme}
          onChange={(theme) => save({ theme })}
          label={t('settings.theme')}
          options={[
            { value: 'system', label: t('settings.themeSystem') },
            { value: 'dark', label: t('settings.themeDark') },
            { value: 'light', label: t('settings.themeLight') },
          ]}
        />
      </Field>
      <Field id="motion" label={t('settings.motion')} hint={t('settings.motionHint')}>
        <Segmented<MotionMode>
          value={settings.motion}
          onChange={(motion) => save({ motion })}
          label={t('settings.motion')}
          options={[
            { value: 'full', label: t('settings.motionFull') },
            { value: 'reduced', label: t('settings.motionReduced') },
            { value: 'off', label: t('settings.motionOff') },
          ]}
        />
      </Field>
      <Field id="density" label={t('settings.density')}>
        <Segmented<Density>
          value={settings.density}
          onChange={(density) => save({ density })}
          label={t('settings.density')}
          options={[
            { value: 'comfortable', label: t('settings.densityComfortable') },
            { value: 'compact', label: t('settings.densityCompact') },
          ]}
        />
      </Field>
    </Card>
    <Card title={t('settings.notifications')} icon={Bell} className="mt">
      <Field id="taskNotify" label={t('settings.taskNotify')} hint={t('settings.taskNotifyHint')}>
        <Segmented<TaskNotify>
          value={settings.taskNotify}
          onChange={(taskNotify) => save({ taskNotify })}
          label={t('settings.taskNotify')}
          options={[
            { value: 'all', label: t('settings.taskNotifyAll') },
            { value: 'approval', label: t('settings.taskNotifyApproval') },
            { value: 'off', label: t('settings.taskNotifyOff') },
          ]}
        />
      </Field>
      <SystemNotifyField />
      <Field id="tray" label={t('settings.tray')} hint={t('settings.trayHint')}>
        <Segmented<'on' | 'off'>
          value={settings.tray.enabled ? 'on' : 'off'}
          onChange={(v) => save({ tray: { enabled: v === 'on' } })}
          label={t('settings.tray')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
    </Card>
    </>
  );
}

const NOTIFY_RESULT: Record<SystemNotifyResult, MessageKey> = {
  shown: 'settings.systemNotifyShown',
  // The test is sent even while Antigravity is in front, so this does not happen; kept for completeness.
  focused: 'settings.systemNotifyShown',
  'no-window': 'settings.systemNotifyNoWindow',
  off: 'settings.systemNotifyOff',
  denied: 'settings.systemNotifyDenied',
  failed: 'settings.systemNotifyFailed',
};

/** Quota and context notices from Antigravity's window while it is in the background. */
function SystemNotifyField() {
  const { t } = useI18n();
  const { settings, update, loaded } = usePrefs();
  const toast = useToast();
  const [testing, setTesting] = useState(false);
  const sn = settings.systemNotify;
  const save = (patch: Partial<SystemNotify>) => void update({ systemNotify: { ...sn, ...patch } }).catch(() => {});
  const test = async () => {
    setTesting(true);
    try {
      const r = await postJson<SystemNotifyTestResponse>('/api/native/notify-test', {});
      // The panel runs on the same computer as Antigravity, so its platform names the right settings app.
      const mac = r.result === 'shown' && /Mac/i.test(navigator.platform || navigator.userAgent);
      toast(t(mac ? 'settings.systemNotifyShownMac' : NOTIFY_RESULT[r.result]), r.result === 'shown' ? 'ok' : 'warn');
    } catch {
      toast(t('settings.systemNotifyFailed'), 'warn');
    } finally {
      setTesting(false);
    }
  };
  return (
    <Field id="systemNotify" label={t('settings.systemNotify')} hint={t('settings.systemNotifyHint')}>
      <div className="sysnotify">
        <label className="check">
          <input type="checkbox" checked={sn.quota} disabled={!loaded} onChange={(e) => save({ quota: e.target.checked })} />
          <span>{t('settings.systemNotifyQuota')}</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={sn.context} disabled={!loaded} onChange={(e) => save({ context: e.target.checked })} />
          <span>{t('settings.systemNotifyContext')}</span>
        </label>
        <Button size="sm" variant="ghost" icon={BellRing} disabled={testing} onClick={() => void test()}>
          {t('settings.systemNotifyTest')}
        </Button>
      </div>
    </Field>
  );
}

type DraftRule = { pattern: string; inputPerMTok: string; outputPerMTok: string; cacheReadPerMTok: string };
const toDraft = (r: PriceRule): DraftRule => ({ pattern: r.pattern, inputPerMTok: String(r.inputPerMTok), outputPerMTok: String(r.outputPerMTok), cacheReadPerMTok: String(r.cacheReadPerMTok) });
const PRICE_KEYS = ['inputPerMTok', 'outputPerMTok', 'cacheReadPerMTok'] as const;

function validPrice(v: string): boolean {
  if (v.trim() === '') return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000;
}

function Pricing() {
  const { t } = useI18n();
  const toast = useToast();
  const { settings, loaded, update } = usePrefs();
  // The usage page's key for its default 30 days, so the two share one cached report.
  const usage = useResource<UsageReport>('/api/usage?range=30d');
  const [rules, setRules] = useState<DraftRule[]>(() => settings.pricing.map(toDraft));
  const [note, setNote] = useState(settings.pricingNote);
  const [saving, setSaving] = useState(false);

  // Server settings arrive after first paint; adopt them until the user edits.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) {
      setRules(settings.pricing.map(toDraft));
      setNote(settings.pricingNote);
    }
  }, [settings.pricing, settings.pricingNote, touched]);

  const invalid = rules.some((r) => !r.pattern.trim() || PRICE_KEYS.some((k) => !validPrice(r[k])));
  const dirty = touched && JSON.stringify({ rules, note }) !== JSON.stringify({ rules: settings.pricing.map(toDraft), note: settings.pricingNote });
  const seen = useMemo(() => (usage.data?.byModel ?? []).map((m) => m.key).filter(Boolean), [usage.data]);
  const unpriced = new Set(usage.data?.unpricedModels ?? []);

  const edit = (i: number, patch: Partial<DraftRule>) => {
    setTouched(true);
    setRules((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const add = (pattern = '') => {
    setTouched(true);
    setRules((list) => [...list, { pattern, inputPerMTok: '', outputPerMTok: '', cacheReadPerMTok: '0' }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      await update({
        pricing: rules.map((r) => ({ pattern: r.pattern.trim(), inputPerMTok: Number(r.inputPerMTok), outputPerMTok: Number(r.outputPerMTok), cacheReadPerMTok: Number(r.cacheReadPerMTok) })),
        pricingNote: note.trim(),
      });
      setTouched(false);
      toast(t('common.saved'));
    } catch {
      // PrefsProvider already reported the error
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      id="pricing"
      title={t('settings.pricing')}
      icon={Receipt}
      className="mt"
      actions={<Badge tone="warn">{t('tier.estimated')}</Badge>}
      footer={
        <>
          <span className="truncate">{t('settings.perMTok')}</span>
          <span className="foot-sep" />
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setTouched(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="primary" loading={saving} disabled={!dirty || invalid} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <p className="prose">{t('settings.pricingDesc')}</p>
      {!loaded ? (
        <SkeletonRows rows={3} />
      ) : (
        <>
          {rules.length === 0 ? (
            <div className="price-empty">{t('settings.noRules')}</div>
          ) : (
            <div className="price-table" role="table">
              <div className="price-row price-row--head" role="row">
                <span role="columnheader">{t('settings.pattern')}</span>
                <span role="columnheader">{t('settings.inputPrice')}</span>
                <span role="columnheader">{t('settings.outputPrice')}</span>
                <span role="columnheader">{t('settings.cachePrice')}</span>
                <span />
              </div>
              {rules.map((r, i) => (
                <div className="price-row" role="row" key={i}>
                  <input className={`input mono ${r.pattern.trim() ? '' : 'is-invalid'}`} value={r.pattern} placeholder={t('settings.patternHint')} onChange={(e) => edit(i, { pattern: e.target.value })} aria-label={t('settings.pattern')} maxLength={120} />
                  {PRICE_KEYS.map((k) => (
                    <input
                      key={k}
                      className={`input input--num num ${validPrice(r[k]) ? '' : 'is-invalid'}`}
                      inputMode="decimal"
                      value={r[k]}
                      placeholder="0.00"
                      onChange={(e) => edit(i, { [k]: e.target.value })}
                      aria-label={t(k === 'inputPerMTok' ? 'settings.inputPrice' : k === 'outputPerMTok' ? 'settings.outputPrice' : 'settings.cachePrice')}
                    />
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={Trash2}
                    aria-label={t('common.remove')}
                    title={t('common.remove')}
                    onClick={() => {
                      setTouched(true);
                      setRules((list) => list.filter((_, j) => j !== i));
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="price-actions">
            <Button size="sm" icon={Plus} onClick={() => add()} disabled={rules.length >= 100}>
              {t('settings.addRule')}
            </Button>
            {seen.length > 0 && (
              <div className="chips">
                <span className="subtle">{t('settings.seenModels')}</span>
                {seen.map((m) => (
                  <button key={m} type="button" className={`chip chip--btn ${unpriced.has(m) ? 'chip--warn' : ''}`} onClick={() => add(m)} title={t('settings.addRule')}>
                    <Plus size={11} />
                    <span className="mono">{m}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="stack-field">
            <span className="field__label">{t('settings.pricingNote')}</span>
            <input
              className="input"
              value={note}
              maxLength={500}
              placeholder={t('settings.pricingNotePlaceholder')}
              onChange={(e) => {
                setTouched(true);
                setNote(e.target.value);
              }}
            />
          </label>
        </>
      )}
    </Card>
  );
}

function Privacy({ meta }: { meta: MetaResponse | undefined }) {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const points: MessageKey[] = ['settings.privacyLocal', 'settings.privacyReadOnly', 'settings.privacyCache', 'settings.privacyNative'];
  return (
    <Card title={t('settings.privacy')} icon={Lock}>
      <ul className="check-list">
        {points.map((k) => (
          <li key={k}>
            <CircleCheck />
            <span>{t(k)}</span>
          </li>
        ))}
      </ul>
      <Field id="sessionIndex" label={t('settings.sessionIndex')} hint={t('settings.sessionIndexHint')}>
        <Segmented<'on' | 'off'>
          value={settings.sessionIndex ? 'on' : 'off'}
          onChange={(v) => void update({ sessionIndex: v === 'on' }).catch(() => {})}
          label={t('settings.sessionIndex')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      <Field id="dataDir" label={t('settings.dataDir')}>
        <span className="mono path">{meta?.dataDir ?? '—'}</span>
      </Field>
    </Card>
  );
}

const ANCHOR_ICON = { ok: CircleCheck, missing: TriangleAlert, unseen: CircleDashed } as const;
const CHECK_ICON = { ok: CircleCheck, failed: CircleX, skipped: CircleDashed } as const;
const SWITCH_STATE = {
  verified: 'settings.compatSwitchVerified',
  checked: 'settings.compatSwitchChecked',
  user: 'settings.compatSwitchUser',
  unchecked: 'settings.compatSwitchPaused',
  failed: 'settings.compatSwitchPaused',
  unknown: 'settings.compatSwitchPaused',
} as const satisfies Record<CompatReport['switching']['reason'], MessageKey>;

function CompatCard({ c, onChecked }: { c: CompatReport; onChecked: () => void }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const [checking, setChecking] = useState(false);
  const v = c.host.version;
  // A version checked by hand, or (once the check has run) the newest of them; older verified ones are listed in shared/host-anchors.
  const verified = v !== null && (v === c.host.verified || c.switching.reason === 'verified');
  const changed = c.rpc.filter((m) => m.changed || (m.lastCode !== null && m.fails > 0));
  const answering = c.rpc.filter((m) => m.lastCode === null).length;
  const feature = (f: string) => tx(`native.c_${f}`, undefined, tx(`native.${f}`, undefined, f));
  // Switching is only offered where ZeroG can read the sign-in: the check then has a credential item.
  const switching = c.check?.items.some((i) => i.id === 'credential') || c.switching.reason === 'user';
  const runCheck = async () => {
    setChecking(true);
    try {
      await postJson('/api/compat/check', {});
      onChecked();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setChecking(false);
    }
  };
  return (
    <Card
      id="compat"
      title={t('settings.compat')}
      icon={Puzzle}
      className="mt"
      footer={<span>{t('settings.compatHint')}</span>}
      actions={
        v ? (
          <Button size="sm" icon={Stethoscope} loading={checking} onClick={() => void runCheck()}>
            {t('settings.compatCheckRun')}
          </Button>
        ) : undefined
      }
    >
      <div className="compat-head">
        {v ? (
          <>
            <span className="compat-head__version">Antigravity {v}</span>
            <Badge tone={verified ? 'ok' : 'warn'}>{verified ? t('settings.compatVerified') : t('settings.compatUnverified')}</Badge>
            {!verified && <span className="subtle">{t('settings.compatVerifiedWith', { version: c.host.verified })}</span>}
            {c.host.previous && <span className="subtle">{t('settings.compatPrevious', { version: c.host.previous })}</span>}
          </>
        ) : null}
        {!c.host.window && <span className="subtle">{t('settings.compatNoWindow')}</span>}
      </div>
      {c.host.window && (
      <ul className="check-table check-table--compat">
        {c.anchors.map((a) => {
          const Icon = ANCHOR_ICON[a.state];
          return (
            <li key={a.id} className={`is-${a.state}`}>
              <Icon className={a.state === 'ok' ? 'ok' : a.state === 'missing' ? 'warn' : 'subtle'} />
              <span className="check-table__name">{tx(`settings.anchor_${a.id}`, undefined, a.id)}</span>
              <span className="check-table__detail truncate">{a.features.map(feature).join(' · ')}</span>
              <span className="check-table__state" title={a.state === 'missing' && a.seenIn ? t('settings.anchorMissingTitle', { version: a.seenIn }) : undefined}>
                {a.state === 'ok' ? t('settings.anchorOk') : a.state === 'missing' ? t('settings.anchorMissing') : t('settings.anchorUnseen')}
              </span>
            </li>
          );
        })}
      </ul>
      )}
      {v && (
        <>
          <div className="compat-sub">
            <span>{t('settings.compatCheck')}</span>
            <span className="subtle">{c.check ? t('settings.compatCheckAt', { time: fmt.relative(c.check.at) }) : t('settings.compatCheckNever')}</span>
          </div>
          {c.check && (
            <ul className="check-table check-table--compat">
              {c.check.items.map((i) => {
                const Icon = CHECK_ICON[i.state];
                return (
                  <li key={i.id} className={i.state === 'failed' ? 'is-bad' : i.state === 'skipped' ? 'is-unseen' : ''}>
                    <Icon className={i.state === 'ok' ? 'ok' : i.state === 'failed' ? 'bad' : 'subtle'} />
                    <span className={`check-table__name truncate${i.kind === 'rpc' ? ' mono' : ''}`}>{i.kind === 'rpc' ? i.id : tx(`settings.check_${i.id}`, undefined, i.id)}</span>
                    <span className="check-table__detail truncate" title={i.detail}>
                      {i.detail}
                    </span>
                    <span className="check-table__state">{i.state === 'ok' ? t('settings.anchorOk') : i.state === 'failed' ? t('settings.compatCheckFailed') : t('settings.compatCheckSkipped')}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {switching && (
            <ul className="check-table check-table--compat">
              <li className={c.switching.allowed ? '' : 'is-missing'}>
                {c.switching.allowed ? <CircleCheck className="ok" /> : <TriangleAlert className="warn" />}
                <span className="check-table__name">{t('settings.compatSwitch')}</span>
                <span className="check-table__detail truncate mono">{c.switching.problems.join(' · ')}</span>
                <span className="check-table__state">{t(SWITCH_STATE[c.switching.reason])}</span>
              </li>
            </ul>
          )}
          {c.enums.length > 0 && (
            <p className="compat-enums subtle">
              <TriangleAlert className="warn" />
              <span className="mono">{t('settings.compatEnums', { list: c.enums.map((e) => `${e.kind}: ${e.values.join(', ')}`).join(' · ') })}</span>
            </p>
          )}
        </>
      )}
      <ul className="check-table check-table--compat compat-rpc">
        {changed.map((m) => (
          <li key={m.method} className={m.changed ? 'is-missing' : 'is-bad'}>
            {m.changed ? <TriangleAlert className="warn" /> : <CircleX className="bad" />}
            <span className="check-table__name mono truncate">{m.method}</span>
            <span className="check-table__detail truncate" title={m.lastError ?? undefined}>
              {m.lastError}
            </span>
            <span className="check-table__state">{m.changed ? t('settings.compatRpcChanged') : t('settings.compatRpcFailing')}</span>
          </li>
        ))}
        {answering > 0 && (
          <li>
            <CircleCheck className="ok" />
            <span className="check-table__name compat-rpc__ok">{t('settings.compatRpcOk', { n: answering })}</span>
          </li>
        )}
      </ul>
    </Card>
  );
}

function PerfCard({ p }: { p: PerfReport }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const s = p.server;
  const pct = (n: number) => fmt.pct(n / 100, 1);
  const mb = (n: number) => `${fmt.num(Math.round(n))} MB`;
  // Render times are often well under a millisecond: keep two decimals there.
  const fine = (ms: number) => new Intl.NumberFormat(locale, { style: 'unit', unit: 'millisecond', unitDisplay: 'narrow', maximumFractionDigits: ms < 10 ? 2 : 0 }).format(ms);
  const rss = s.samples.map((x) => x.rssMb);
  return (
    <Card id="perf" title={t('settings.perf')} icon={Activity} className="mt" footer={<span>{t('settings.perfHint')}</span>}>
      <div className="perf-grid">
        <Stat label={t('settings.perfCpu')} value={pct(s.cpuPct)} />
        <Stat label={t('settings.perfCpuAvg')} value={pct(s.cpuPctAvg)} />
        <Stat label={t('settings.perfMemory')} value={mb(s.rssMb)} sub={t('settings.perfHeap', { n: fmt.num(Math.round(s.heapMb)) })} />
        <Stat label={t('settings.perfUptime')} value={fmt.duration(s.uptimeSec * 1000)} />
      </div>
      {rss.length > 1 && (
        <div className="perf-trend">
          <div className="perf-trend__head">
            <span>{t('settings.perfTrend')}</span>
            <span className="num subtle">
              {mb(Math.min(...rss))} – {mb(Math.max(...rss))}
            </span>
          </div>
          <Sparkline values={rss} height={36} />
        </div>
      )}
      <div className="perf-windows">
        <div className="perf-trend__head">
          <span>{t('settings.perfWindows')}</span>
        </div>
        {p.windows.length === 0 ? (
          <p className="subtle perf-windows__empty">{t('settings.perfNoWindow')}</p>
        ) : (
          <ul className="check-table check-table--compat">
            {p.windows.map((w, i) => (
              <li key={`${w.path}-${i}`} className={w.tripped ? 'is-bad' : ''}>
                {w.tripped ? <CircleX className="bad" /> : <CircleCheck className="ok" />}
                <span className="check-table__name mono truncate">{w.path}</span>
                <span className="check-table__detail truncate" title={w.tripped ?? undefined}>
                  {w.tripped
                    ? t('settings.perfTripped', { reason: w.tripped })
                    : t('settings.perfWindowLine', { renders: fmt.num(w.renders), avg: fine(w.avgMs), max: fine(w.maxMs), nodes: fmt.num(w.nodes) }) +
                      (w.fxFrames ? ` · ${t('settings.perfWindowFx', { frames: fmt.num(w.fxFrames), avg: fine(w.fxAvgMs) })}` : '')}
                </span>
                <span className="check-table__state num subtle">{fmt.duration(w.uptimeSec * 1000)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Diagnostics() {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const diag = useResource<DiagnosticsResponse>('/api/diagnostics', { maxAgeMs: 5_000 });
  const d = diag.data;
  const [exporting, setExporting] = useState(false);
  const doExport = async () => {
    setExporting(true);
    try {
      const name = await download('/api/diagnostics/export', 'zerog-diagnostics.json');
      toast(t('settings.exportedDiag', { file: name }));
    } catch (error) {
      toast((error as Error).message, 'bad');
    } finally {
      setExporting(false);
    }
  };
  return (
    <>
      <Card
        id="diagnostics"
        title={t('settings.diagnostics')}
        icon={Stethoscope}
        actions={
          <>
            <Button size="sm" icon={Download} loading={exporting} onClick={() => void doExport()} title={t('settings.exportDiagHint')}>
              {t('settings.exportDiag')}
            </Button>
            <Button size="sm" icon={Stethoscope} loading={diag.refreshing || diag.loading} onClick={diag.reload}>
              {t('settings.runDiagnostics')}
            </Button>
          </>
        }
        footer={
          <span>
            {t('settings.diagnosticsHint')} {t('settings.exportDiagHint')}
          </span>
        }
      >
        {diag.loading ? (
          <SkeletonRows rows={6} />
        ) : diag.error && !d ? (
          <ErrorState error={diag.error} onRetry={diag.reload} compact />
        ) : (
          <ul className="check-table">
            {d?.checks.map((c) => (
              <li key={c.id} className={c.ok ? '' : 'is-bad'}>
                {c.ok ? <CircleCheck className="ok" /> : <CircleX className="bad" />}
                <span className="check-table__name">{tx(`settings.check${c.id}`, undefined, c.id)}</span>
                <span className="check-table__detail truncate" title={c.detail}>
                  {c.ok ? (c.count !== undefined ? t('settings.itemsCount', { n: c.count }) : '') : c.detail}
                </span>
                <span className="num subtle">{fmt.ms(c.ms)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {d?.compat && <CompatCard c={d.compat} onChecked={diag.reload} />}
      {d?.perf && <PerfCard p={d.perf} />}
      <Card id="logs" title={t('settings.logs')} className="mt" bodyClass="card__body--flush">
        {!d?.logs.length ? (
          <EmptyState title={t('settings.noLogs')} />
        ) : (
          <div className="log-view" role="log">
            {d.logs
              .slice()
              .reverse()
              .map((l, i) => (
                <div className={`log-line log-line--${l.level}`} key={`${l.time}-${i}`}>
                  <span className="log-line__time num">{new Date(l.time).toLocaleTimeString()}</span>
                  <span className="log-line__level">{l.level}</span>
                  <span className="log-line__scope">{l.scope}</span>
                  <span className="log-line__msg">{l.message}</span>
                </div>
              ))}
          </div>
        )}
      </Card>
    </>
  );
}

function About({ meta, error, reload }: { meta: MetaResponse | undefined; error: ReturnType<typeof useResource<MetaResponse>>['error']; reload: () => void }) {
  const { t } = useI18n();
  if (error && !meta) return <ErrorState error={error} onRetry={reload} />;
  const via = meta?.host.source === 'sidecar-env' ? t('settings.viaSidecarEnv') : meta?.host.source === 'daemon-file' ? t('settings.viaDaemonFile') : t('settings.viaNone');
  const rows: [string, React.ReactNode][] = [
    [t('settings.version'), <span className="mono">{meta?.version ?? '—'}</span>],
    [t('update.aboutStatus'), <UpdateSummary />],
    [t('settings.mode'), meta ? (meta.mode === 'sidecar' ? t('status.sidecar') : t('status.standalone')) : '—'],
    [t('settings.host'), meta?.host.connected ? <Badge tone="ok">{meta.host.lsVersion ?? t('status.connected')}</Badge> : <Badge tone="bad">{t('status.disconnected')}</Badge>],
    [t('settings.via'), via],
    [t('settings.node'), <span className="mono">{meta?.nodeVersion ?? '—'}</span>],
    [t('settings.platform'), <span className="mono">{meta?.platform ?? '—'}</span>],
    [t('settings.dataDir'), <span className="mono path">{meta?.dataDir ?? '—'}</span>],
    ['Antigravity', <span className="mono path">{meta?.appDataDir ?? '—'}</span>],
  ];
  return (
    <Card id="about" title={t('settings.about')} icon={Info}>
      <dl className="kv kv--wide">
        {rows.map(([k, v]) => (
          <div className="kv__row" key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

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

interface Found {
  entry: SettingEntry;
  label: string;
  hint: string;
  group: string;
  section: string;
}

/** Results across every section (and the settings kept on other pages); Enter or a click goes to the setting. */
function SearchResults({ results, query, active, onOpen, onHover }: { results: Found[]; query: string; active: number; onOpen: (f: Found) => void; onHover: (i: number) => void }) {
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
function useFocusSetting(section: Section, focus: string | null) {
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
const strip = (s: string) => s.replace(/\{[^{}]*\}/g, '').replace(/\s+/g, ' ').trim();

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
