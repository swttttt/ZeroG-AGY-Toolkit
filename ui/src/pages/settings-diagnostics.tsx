import { Activity, CircleCheck, CircleDashed, CircleX, Download, Puzzle, Stethoscope, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { CompatReport, DiagnosticsResponse, PerfReport } from '../../../src/shared/api';
import { Sparkline } from '../charts/charts';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Stat } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { download, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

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

export function Diagnostics() {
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
