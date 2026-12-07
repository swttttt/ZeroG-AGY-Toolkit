import { AppWindow, CheckCircle2, Copy, History, Info, Languages, Link2, Rocket, ShieldAlert, Trash2, Undo2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { NATIVE_TRANSLATION_LOCALES, type NativeAction, type NativeShortcut, type NativeShortcutResult, type NativeStatus } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { RelaunchDialog } from '../components/RelaunchDialog';
import { EnhanceCard } from './NativeEnhance';
import { DictionaryCard } from './native-dictionary';
import { Field } from '../components/field';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { LOCALE_NAMES, useI18n, type MessageKey } from '../i18n';
import { ApiError, copyText, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const STATUS_KEY = '/api/native';
const ACTIONS_KEY = '/api/native/actions';

const KIND_KEY: Record<NativeShortcut['kind'], MessageKey> = {
  desktop: 'native.kindDesktop',
  'desktop-all': 'native.kindDesktopAll',
  'start-menu': 'native.kindStartMenu',
  'start-menu-all': 'native.kindStartMenuAll',
  taskbar: 'native.kindTaskbar',
  launcher: 'native.kindLauncher',
};

const ACTION_KEY: Record<NativeAction['action'], MessageKey> = {
  relaunch: 'native.actionRelaunch',
  'shortcuts-apply': 'native.actionApply',
  'shortcuts-restore': 'native.actionRestore',
  'shortcuts-auto': 'native.actionAuto',
};

/** On macOS "shortcuts" are the one launcher app, so the history says so. */
const ACTION_KEY_MAC: Partial<Record<NativeAction['action'], MessageKey>> = {
  'shortcuts-apply': 'native.actionApplyMac',
  'shortcuts-restore': 'native.actionRestoreMac',
};

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : String(error));
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const isMac = (s: NativeStatus) => s.platform === 'darwin';

/** Where a window is, in words: home, a conversation, or the raw path. */
function windowPlace(path: string, t: ReturnType<typeof useI18n>['t']): string {
  if (!path || path === '/') return t('native.pathHome');
  if (path.startsWith('/c/')) return t('native.pathConversation');
  return path;
}

/** What the relaunch helper last wrote (its log is plain English for support). */
function relaunchState(line: string): 'done' | 'aborted' | 'pending' {
  if (line.startsWith('launched')) return 'done';
  if (line.startsWith('aborted')) return 'aborted';
  return 'pending';
}

function TranslateCard({ s, onRestart }: { s: NativeStatus; onRestart: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const { settings, loaded, update } = usePrefs();
  // Until the settings arrive, the server's view avoids a flash of the wrong state.
  const on = loaded ? settings.nativeTranslate : s.translate.enabled;
  const { endpoint } = s;

  const stats = s.windows.map((w) => w.stats).filter((x): x is NonNullable<typeof x> => x !== null);
  const busy = stats.reduce((n, x) => n + x.busyMs, 0);
  const longest = stats.reduce((n, x) => Math.max(n, x.maxBatchMs), 0);
  const problems = s.windows.flatMap((w) => [w.error, w.stats?.tripped ?? null]).filter((x): x is string => !!x);
  const conflict = s.windows.map((w) => w.conflict).find((x): x is string => !!x);

  const portBadge =
    endpoint.state === 'ok' ? (
      <Badge tone="ok">{t('native.portOk', { port: String(endpoint.port ?? '') })}</Badge>
    ) : endpoint.state === 'unreachable' ? (
      <Badge tone="warn">{t('native.portUnreachable')}</Badge>
    ) : endpoint.state === 'foreign' ? (
      <Badge tone="bad">{t('native.portForeign')}</Badge>
    ) : (
      <Badge>{t('native.portMissing')}</Badge>
    );

  // One line that says what the user should know right now.
  let notice: { tone: 'info' | 'warn'; text: string; restart?: boolean } | null = null;
  if (s.safeMode) notice = { tone: 'warn', text: t('native.safeMode') };
  else if (conflict) notice = { tone: 'warn', text: t('native.conflictNotice', { name: conflict }) };
  else if (on && !s.translate.available) notice = { tone: 'warn', text: t('native.langUnavailable', { languages: NATIVE_TRANSLATION_LOCALES.map((l) => LOCALE_NAMES[l]).join(' · ') }) };
  else if (on && endpoint.state !== 'ok') notice = { tone: 'info', text: t(isMac(s) ? 'native.needEnhancedMac' : 'native.needEnhanced'), restart: s.launch.supported && !!s.launch.exe };
  else if (on && s.windows.length === 0) notice = { tone: 'info', text: t('native.waiting') };

  return (
    <Card title={t('native.translateTitle')} icon={Languages} actions={<Badge tone="accent">{t('native.experimental')}</Badge>}>
      <Field id="nativeTranslate" label={t('native.translate')} hint={t('native.translateHint')}>
        <Segmented<'on' | 'off'>
          value={on ? 'on' : 'off'}
          onChange={(v) => void update({ nativeTranslate: v === 'on' }).catch(() => {})}
          label={t('native.translate')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      {notice && (
        <div className={`callout ${notice.tone === 'warn' ? 'callout--warn' : ''} native-notice`} role="status">
          {notice.tone === 'warn' ? <ShieldAlert /> : <Info />}
          <p>{notice.text}</p>
          {notice.restart && (
            <Button size="sm" variant="primary" icon={Rocket} onClick={onRestart} className="native-notice__action">
              {t('native.bannerRestart')}
            </Button>
          )}
        </div>
      )}
      <dl className="kv kv--wide native-kv">
        <div className="kv__row">
          <dt>{t('native.port')}</dt>
          <dd className="native-kv__line">
            {portBadge}
            {endpoint.browser && <span className="mono subtle">{endpoint.browser}</span>}
          </dd>
        </div>
        <div className="kv__row">
          <dt>{t('native.windows')}</dt>
          <dd>
            {s.windows.length === 0 ? (
              <span className="subtle">{t('native.noWindows')}</span>
            ) : (
              <ul className="native-windows">
                {s.windows.map((w, i) => (
                  <li key={`${w.attachedAt}-${i}`}>
                    <span title={w.path}>{windowPlace(w.path, t)}</span>
                    {w.conflict ? (
                      <Badge tone="warn">{t('native.windowConflict', { name: w.conflict })}</Badge>
                    ) : (
                      <span className="subtle">{w.stats?.active ? t('native.windowApplied', { n: fmt.num(w.stats.applied) }) : t('native.windowIdle')}</span>
                    )}
                    {(w.error || w.stats?.tripped) && <Badge tone="bad">{t('native.windowError')}</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        {stats.length > 0 && (
          <div className="kv__row">
            <dt>{t('native.cost')}</dt>
            <dd className="num">{t('native.costValue', { total: fmt.ms(busy), max: fmt.ms(longest) })}</dd>
          </div>
        )}
        {(problems.length > 0 || s.lastError) && (
          <div className="kv__row">
            <dt>{t('native.errors')}</dt>
            <dd className="native-kv__err">{[...new Set([...problems, ...(s.lastError ? [s.lastError] : [])])].slice(0, 3).join(' · ')}</dd>
          </div>
        )}
      </dl>
    </Card>
  );
}

type Pending = 'apply' | 'restore' | null;

function LaunchCard({ s, reload, onRestart }: { s: NativeStatus; reload: () => void; onRestart: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings, update } = usePrefs();
  const actions = useResource<{ actions: NativeAction[] }>(ACTIONS_KEY);
  const [dialog, setDialog] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const { launch } = s;
  const mac = isMac(s);
  const launcherMode = mac || s.platform === 'linux';
  const toApply = launch.shortcuts.filter((x) => !x.enhanced);
  const toRestore = launch.shortcuts.filter((x) => x.managed);
  const last = launch.lastRelaunch;
  const lastState = last ? relaunchState(last.line) : null;

  const open = (d: Pending) => setDialog(d);

  const shortcuts = async (action: 'apply' | 'restore') => {
    setBusy(true);
    try {
      const res = await postJson<{ results: NativeShortcutResult[] }>('/api/native/shortcuts', { action, confirm: true });
      const changed = res.results.filter((r) => r.changed).length;
      const failed = res.results.filter((r) => !r.ok);
      if (!launcherMode) toast(t('native.shortcutsDone', { changed, failed: failed.length }), failed.length ? 'warn' : 'ok');
      else if (failed[0]) toast(t('native.actionFailed', { error: failed[0].error ?? '' }), 'bad');
      else if (action === 'restore') toast(t('native.launcherRemoved'), 'ok');
      else if (res.results.some((r) => r.note === 'icon')) toast(t('native.launcherNoIcon'), 'warn');
      else toast(t('native.launcherCreated'), 'ok');
      setDialog(null);
      reload();
      void actions.reload();
    } catch (error) {
      toast(t('native.actionFailed', { error: errorText(error) }), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const copy = () =>
    void copyText(launch.manualCommand)
      .then(() => toast(t('common.copied')))
      .catch(() => {});

  return (
    <>
      <Card title={t('native.launchTitle')} icon={Rocket} className="mt">
        <div className="callout callout--warn native-notice">
          <ShieldAlert />
          <p>{t('native.launchRisk')}</p>
        </div>
        {!launch.supported && (
          <div className="callout native-notice">
            <Info />
            <p>{t('native.unsupported')}</p>
          </div>
        )}
        {launch.supported && mac && (
          <div className="callout native-notice">
            <Info />
            <p>{t('native.macUnverified')}</p>
          </div>
        )}
        <Field
          id="relaunch"
          label={t('native.relaunch')}
          hint={
            <>
              {t(endpoint(s) ? 'native.relaunchHintActive' : 'native.relaunchHint')}
              {last && lastState && (
                <span className={`native-last native-last--${lastState}`}>
                  {t(lastState === 'done' ? 'native.lastDone' : lastState === 'aborted' ? 'native.lastAborted' : 'native.lastPending', { time: fmt.dateTime(last.at) })}
                </span>
              )}
            </>
          }
        >
          <Button icon={Rocket} variant={endpoint(s) ? 'default' : 'primary'} disabled={!launch.supported || !launch.exe || s.safeMode} onClick={onRestart} title={!launch.exe && launch.supported ? t(mac ? 'native.noExeMac' : 'native.noExe') : undefined}>
            {t('native.relaunchButton')}
          </Button>
        </Field>
        {launch.supported && mac && (
          <Field id="nativeAutoRelaunchMac" label={t('native.macAutoRelaunch')} hint={t('native.macAutoRelaunchHint')}>
            <Segmented<'on' | 'off'>
              value={settings.nativeAutoRelaunchMac ? 'on' : 'off'}
              onChange={(v) => void update({ nativeAutoRelaunchMac: v === 'on' }).catch(() => {})}
              label={t('native.macAutoRelaunch')}
              options={[
                { value: 'on', label: t('native.on') },
                { value: 'off', label: t('native.off') },
              ]}
            />
          </Field>
        )}
        {launch.supported && launcherMode && (
          <Field id="launcher" label={t('native.launcher')} hint={t('native.launcherHint')}>
            <div className="native-buttons">
              {toRestore.length > 0 ? (
                <Button icon={Trash2} onClick={() => open('restore')}>
                  {t('native.launcherRemove')}
                </Button>
              ) : (
                <Button icon={AppWindow} disabled={!launch.exe || s.safeMode} title={!launch.exe ? t(mac ? 'native.noExeMac' : 'native.noExe') : undefined} onClick={() => open('apply')}>
                  {t('native.launcherCreate')}
                </Button>
              )}
            </div>
          </Field>
        )}
        {launch.supported && !launcherMode && (
          <Field id="desktopShortcuts" label={t('native.shortcuts')} hint={t('native.shortcutsHint')}>
            <div className="native-buttons">
              <Button icon={Undo2} disabled={toRestore.length === 0} onClick={() => open('restore')}>
                {t('native.restoreButton')}
              </Button>
              <Button icon={Link2} disabled={toApply.length === 0 || s.safeMode} onClick={() => open('apply')}>
                {t('native.applyButton')}
              </Button>
            </div>
          </Field>
        )}
        {launch.supported &&
          (launch.shortcutsError ? (
            <p className="native-kv__err">{t('native.shortcutsError', { error: launch.shortcutsError })}</p>
          ) : launch.shortcuts.length === 0 ? (
            <p className="subtle native-empty">{t('native.shortcutsNone')}</p>
          ) : (
            <ul className="side-list native-shortcuts">
              {launch.shortcuts.map((x) => (
                <li key={x.path} className="side-row">
                  {x.kind === 'launcher' ? <AppWindow className="native-shortcuts__icon" /> : <Link2 className="native-shortcuts__icon" />}
                  <div className="side-row__main">
                    <span className="truncate">
                      {x.kind === 'launcher' ? fileName(x.path).replace(/\.(app|desktop)$/i, '') : fileName(x.path)} <span className="subtle">· {t(KIND_KEY[x.kind])}</span>
                    </span>
                    <span className="subtle mono truncate" title={x.path}>
                      {x.path}
                    </span>
                  </div>
                  {x.kind === 'launcher' ? (
                    <Badge tone={x.enhanced ? 'ok' : undefined}>{t(x.enhanced ? 'native.launcherReady' : 'native.launcherMissing')}</Badge>
                  ) : (
                    <>
                      {x.managed && <span className="subtle native-shortcuts__by">{t('native.managed')}</span>}
                      <Badge tone={x.enhanced ? 'ok' : undefined}>{t(x.enhanced ? 'native.shortcutEnhanced' : 'native.shortcutPlain')}</Badge>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ))}
        <Field id="manual" label={t('native.manual')} hint={t('native.manualHint')}>
          <div className="native-command">
            <code className="mono" title={launch.manualCommand}>
              {launch.manualCommand}
            </code>
            <Button size="sm" variant="ghost" iconOnly icon={Copy} aria-label={t('common.copy')} title={t('common.copy')} onClick={copy} />
          </div>
        </Field>
      </Card>

      <Card title={t('native.history')} icon={History} className="mt" bodyClass="card__body--flush">
        {actions.loading ? (
          <div className="pad">
            <SkeletonRows rows={2} />
          </div>
        ) : actions.error && !actions.data ? (
          <ErrorState error={actions.error} onRetry={actions.reload} compact />
        ) : !actions.data?.actions.length ? (
          <EmptyState icon={History} title={t('native.noHistory')} desc={t('native.noHistoryDesc')} />
        ) : (
          <ul className="side-list">
            {actions.data.actions.slice(0, 10).map((a) => (
              <li key={a.id} className="side-row">
                {a.ok ? <CheckCircle2 className="step-icon step-icon--done" /> : <XCircle className="step-icon step-icon--error" />}
                <div className="side-row__main">
                  <span className="truncate">{t((launcherMode && ACTION_KEY_MAC[a.action]) || ACTION_KEY[a.action])}</span>
                  <span className="subtle">{fmt.dateTime(a.at)}</span>
                  {!a.ok && a.detail && <span className="side-row__err">{a.detail}</span>}
                </div>
                <Badge tone={a.ok ? 'ok' : 'bad'}>{t(a.ok ? 'native.ok' : 'native.failed')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={dialog === 'apply'}
        busy={busy}
        title={t(launcherMode ? 'native.launcherCreateTitle' : 'native.applyTitle')}
        confirmLabel={t(launcherMode ? 'native.launcherCreate' : 'native.applyButton')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void shortcuts('apply')}
        onClose={() => setDialog(null)}
      >
        <p>{launcherMode ? t('native.launcherCreateBody') : t('native.applyBody', { n: toApply.length })}</p>
        <ul className="native-running">
          {toApply.map((x) => (
            <li key={x.path} className="mono truncate" title={x.path}>
              {x.path}
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'restore'}
        busy={busy}
        title={t(launcherMode ? 'native.launcherRemoveTitle' : 'native.restoreTitle')}
        confirmLabel={t(launcherMode ? 'native.launcherRemove' : 'native.restoreButton')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void shortcuts('restore')}
        onClose={() => setDialog(null)}
      >
        <p>{launcherMode ? t('native.launcherRemoveBody') : t('native.restoreBody', { n: toRestore.length })}</p>
      </ConfirmDialog>
    </>
  );
}

const endpoint = (s: NativeStatus) => s.endpoint.state === 'ok';

/** Settings → 原生界面: the Antigravity UI translation, the in-window components and enhanced-mode launch. */
export function NativeSettings() {
  const { t } = useI18n();
  const status = useResource<NativeStatus>(STATUS_KEY, { pollMs: 5000, maxAgeMs: 3000 });
  const [restart, setRestart] = useState(false);
  if (status.loading)
    return (
      <Card title={t('native.translateTitle')} icon={Languages}>
        <SkeletonRows rows={4} />
      </Card>
    );
  if (status.error && !status.data) return <ErrorState error={status.error} onRetry={status.reload} />;
  const s = status.data!;
  return (
    <>
      <TranslateCard s={s} onRestart={() => setRestart(true)} />
      <DictionaryCard s={s} />
      <EnhanceCard s={s} />
      <LaunchCard s={s} reload={status.reload} onRestart={() => setRestart(true)} />
      <RelaunchDialog open={restart} onClose={() => setRestart(false)} />
    </>
  );
}
