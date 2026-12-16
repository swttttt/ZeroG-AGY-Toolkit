import { ArrowLeftRight, CircleCheck, CircleDashed, CircleX, History, KeyRound, Pencil, ShieldCheck, Stethoscope, TriangleAlert, UserRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountFeatures, AccountHealth, AccountHealthCheck, AccountsResponse, AccountSwitchCheck, HealthStatus } from '../../../src/shared/api';
import { Dialog } from '../components/dialog';
import { EmptyState, ErrorState, HostDownState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, TierTag } from '../components/ui';
import { useI18n, type I18n, type MessageKey } from '../i18n';
import { eventText, eventTone, planLabel } from '../lib/accounts';
import type { Fmt } from '../lib/format';
import { useFmt, useNow } from '../lib/hooks';
import { isHostDown, useResource } from '../lib/resource';
import { navigate, useRoute } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { KnownCard, MetaEditor } from './accounts-known';
import { AutomationCard, SshCard, SuggestionBanner } from './accounts-auto';
import { SaveSignInDialog, SwitchBanner, SwitchDialog, type SwitchStart } from './AccountSwitch';

const FEATURES: Array<keyof AccountFeatures> = ['webSearch', 'browser', 'background', 'mcp', 'autoRunCommands', 'knowledgeBase'];

function StatusIcon({ s }: { s: HealthStatus }) {
  if (s === 'ok') return <CircleCheck className="acct-hc__icon is-ok" aria-hidden />;
  if (s === 'warn') return <TriangleAlert className="acct-hc__icon is-warn" aria-hidden />;
  if (s === 'bad') return <CircleX className="acct-hc__icon is-bad" aria-hidden />;
  return <CircleDashed className="acct-hc__icon" aria-hidden />;
}

function checkText(c: AccountHealthCheck, t: I18n['t'], fmt: Fmt, now: number): string {
  const p = c.params ?? {};
  if (c.status === 'skip') return t('accounts.h_skip');
  const reason = typeof p.reason === 'string' ? p.reason : '';
  switch (c.id) {
    case 'host':
      return c.status === 'ok' ? t('accounts.h_hostOk', { version: String(p.version || '—') }) : t('accounts.h_hostBad');
    case 'auth':
      return c.status === 'ok' ? t('accounts.h_authOk') : c.status === 'bad' ? t('accounts.h_authBad') : t('accounts.h_unavailable');
    case 'scopes':
      return c.status === 'ok' ? t('accounts.h_scopesOk', { n: Number(p.n ?? 0) }) : t('accounts.h_scopesWarn');
    case 'plan':
      return c.status === 'ok' ? t('accounts.h_planOk', { plan: String(p.plan ?? '') }) : reason === 'signedOut' ? t('accounts.h_planSignedOut') : reason === 'unknown' ? t('accounts.h_planUnknown') : t('accounts.h_unavailable');
    case 'quota':
      return c.status === 'ok' ? t('accounts.h_quotaOk', { n: Number(p.n ?? 0) }) : reason === 'empty' ? t('accounts.h_quotaEmpty') : t('accounts.h_unavailable');
    case 'quotaLevel': {
      const reset = typeof p.reset === 'string' ? fmt.until(p.reset, now) : '—';
      const params = { group: String(p.group ?? ''), pct: fmt.pct(Number(p.pct ?? 0) / 100, 0), reset };
      return c.status === 'ok' ? t('accounts.h_levelOk', params) : c.status === 'warn' ? t('accounts.h_levelLow', params) : t('accounts.h_levelEmpty', params);
    }
    case 'models':
      return c.status === 'ok' ? t('accounts.h_modelsOk', { n: Number(p.n ?? 0) }) : reason ? t('accounts.h_unavailable') : t('accounts.h_modelsNone');
  }
}

const CHECK_LABEL: Record<AccountHealthCheck['id'], MessageKey> = {
  host: 'accounts.hc_host',
  auth: 'accounts.hc_auth',
  scopes: 'accounts.hc_scopes',
  plan: 'accounts.hc_plan',
  quota: 'accounts.hc_quota',
  quotaLevel: 'accounts.hc_quotaLevel',
  models: 'accounts.hc_models',
};

function HealthCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const h = useResource<AccountHealth>('/api/accounts/health', { maxAgeMs: 30_000 });
  const worst = h.data?.checks.reduce<HealthStatus>((w, c) => (c.status === 'bad' || (c.status === 'warn' && w !== 'bad') ? c.status : w), 'ok');
  return (
    <Card
      title={t('accounts.health')}
      icon={Stethoscope}
      className="span-4 acct-side"
      actions={
        <>
          <TierTag tier="official" />
          <Button size="sm" variant="ghost" loading={h.refreshing} onClick={h.reload}>
            {t('accounts.recheck')}
          </Button>
        </>
      }
    >
      {h.loading && !h.data ? (
        <SkeletonRows rows={6} gap={10} />
      ) : h.error && !h.data ? (
        <ErrorState error={h.error} onRetry={h.reload} compact />
      ) : h.data ? (
        <>
          <p className={`acct-hc__sum is-${worst}`}>{worst === 'ok' ? t('accounts.healthOk') : worst === 'warn' ? t('accounts.healthWarn') : t('accounts.healthBad')}</p>
          <ul className="acct-hc">
            {h.data.checks.map((c) => (
              <li key={c.id} className={`is-${c.status}`}>
                <StatusIcon s={c.status} />
                <span className="acct-hc__name">{t(CHECK_LABEL[c.id])}</span>
                <span className="acct-hc__text">{checkText(c, t, fmt, now)}</span>
              </li>
            ))}
          </ul>
          <p className="subtle acct-hc__at">{t('accounts.checkedAt', { time: fmt.relative(h.data.at, now) })}</p>
        </>
      ) : null}
    </Card>
  );
}

function CurrentCard({ data, onSwitch }: { data: AccountsResponse; onSwitch: () => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const cur = data.current;
  const rec = cur ? data.accounts.find((a) => a.id === cur.id) : undefined;
  const oneClick = data.vault.supported && !!rec;
  const isSaved = !!rec && data.vault.saved.includes(rec.id);
  return (
    <Card
      title={t('accounts.current')}
      icon={UserRound}
      className="span-8 acct-main"
      actions={
        <>
          <TierTag tier="official" />
          <Button size="sm" icon={ArrowLeftRight} onClick={onSwitch} disabled={!data.hostConnected}>
            {t('accounts.switch')}
          </Button>
        </>
      }
    >
      {!cur || !rec ? (
        <EmptyState icon={UserRound} title={t('accounts.notSignedIn')} desc={t('accounts.notSignedInDesc')} />
      ) : (
        <div className="acct-cur">
          <div className="acct-cur__id">
            {cur.avatarDataUrl ? <img className="avatar avatar--lg" src={cur.avatarDataUrl} alt="" /> : <div className="acct-cur__ph"><UserRound /></div>}
            <div className="acct-cur__who">
              <div className="acct-cur__name">
                {cur.name || rec.masked}
                {rec.group && <Badge>{rec.group}</Badge>}
              </div>
              <div className="subtle">
                {rec.masked}
                {rec.note ? ` · ${rec.note}` : ''}
              </div>
              <div className="acct-cur__badges">
                {planLabel(rec.plan) && <Badge tone="accent">{planLabel(rec.plan)}</Badge>}
                {cur.auth ? cur.auth.valid ? <Badge tone="ok" icon={ShieldCheck}>{t('accounts.authValid')}</Badge> : <Badge tone="bad">{t('accounts.authInvalid')}</Badge> : <Badge>{t('accounts.authUnknown')}</Badge>}
                {oneClick && isSaved && (
                  <Badge icon={KeyRound} title={t('accounts.oneClickOnHint')}>
                    {t('accounts.oneClickOn')}
                  </Badge>
                )}
              </div>
              {oneClick && !isSaved && (
                <div className="acct-oneclick">
                  <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setSaving(true)}>
                    {t('accounts.oneClickEnable')}
                  </Button>
                  <span className="subtle">{t('accounts.oneClickWhy')}</span>
                </div>
              )}
            </div>
            {!editing && (
              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(true)}>
                {t('accounts.editMeta')}
              </Button>
            )}
          </div>
          {editing && <MetaEditor rec={rec} groups={data.groups} onDone={() => setEditing(false)} />}
          <SaveSignInDialog open={saving} rec={rec} onClose={() => setSaving(false)} />
          {cur.features && (
            <div className="acct-feat" aria-label={t('accounts.features')}>
              <span className="acct-feat__label">{t('accounts.features')}</span>
              {FEATURES.filter((f) => cur.features![f] !== undefined).map((f) => (
                <span key={f} className={`acct-feat__item ${cur.features![f] ? 'is-on' : 'is-off'}`}>
                  {cur.features![f] ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
                  {t(`accounts.f_${f}` as MessageKey)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function EventsCard({ data }: { data: AccountsResponse }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const byId = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);
  return (
    <Card title={t('accounts.events')} icon={History} className="span-12">
      {!data.events.length ? (
        <EmptyState icon={History} title={t('accounts.eventsEmpty')} />
      ) : (
        <ol className="acct-ev">
          {data.events.slice(0, 40).map((e, i) => (
            <li key={`${e.at}-${i}`} className={eventTone(e.kind) ? `is-${eventTone(e.kind)}` : ''}>
              <time dateTime={e.at} title={fmt.dateTime(e.at)}>
                {fmt.relative(e.at, now)}
              </time>
              <span>{eventText(e, byId, t)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="subtle acct-ev__note">{t('accounts.eventsNote')}</p>
    </Card>
  );
}

/**
 * Without a place to keep saved sign-ins, switching happens in Antigravity's own
 * sign-in; ZeroG says what it would interrupt, walks through the steps and
 * notices when the other account is in.
 */
function GuideDialog({ open, data, onClose }: { open: boolean; data: AccountsResponse; onClose: () => void }) {
  const { t } = useI18n();
  const check = useResource<AccountSwitchCheck>(open ? '/api/accounts/switch-check' : null, { maxAgeMs: 0 });
  const live = useResource<AccountsResponse>(open ? '/api/accounts' : null, { pollMs: 3000, maxAgeMs: 0 });
  const start = useRef<string | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: remembers the account at the moment the dialog opens
  useEffect(() => {
    if (open) start.current = data.current?.id ?? null;
    else start.current = undefined;
  }, [open]);
  const now = live.data ?? data;
  const from = start.current;
  const signedOut = from !== undefined && !now.current;
  const switched = from !== undefined && !!now.current && now.current.id !== from;
  const target = switched ? now.accounts.find((a) => a.id === now.current!.id) : undefined;
  const running = check.data?.running ?? 0;
  return (
    <Dialog
      open={open}
      title={t('accounts.switchTitle')}
      onClose={onClose}
      footer={
        <Button variant={switched ? 'primary' : 'default'} onClick={onClose}>
          {switched ? t('common.done') : t('common.close')}
        </Button>
      }
    >
      <p>{t('accounts.switchIntro')}</p>
      {running > 0 && (
        <div className="callout callout--warn acct-sw__warn">
          <TriangleAlert />
          <p>{t('accounts.switchRunning', { n: running })}</p>
        </div>
      )}
      <ol className="acct-sw">
        <li className={signedOut || switched ? 'is-done' : 'is-now'}>{t('accounts.switchStep1')}</li>
        <li className={switched ? 'is-done' : signedOut ? 'is-now' : ''}>{t('accounts.switchStep2')}</li>
        <li className={switched ? 'is-done' : ''}>{switched ? t('accounts.switchDone', { account: target ? target.note || target.masked : '' }) : t('accounts.switchStep3')}</li>
      </ol>
      <p className="subtle">{switched ? t('accounts.switchRecorded') : signedOut ? t('accounts.switchWaitingIn') : t('accounts.switchWaitingOut')}</p>
    </Dialog>
  );
}

export function AccountsPage() {
  const { t } = useI18n();
  const [fast, setFast] = useState(false);
  const res = useResource<AccountsResponse>('/api/accounts', { pollMs: fast ? 2_000 : 30_000 });
  // undefined: closed; null: pick an account; an id: confirm that one.
  const [switching, setSwitching] = useState<SwitchStart | undefined>(undefined);
  const data = res.data;
  // The sidebar's account menu lands here with ?switch=<id> | add | pick: open the same dialog, then drop the parameter.
  const ask = useRoute().params.get('switch');
  useEffect(() => {
    if (!ask) return;
    setSwitching(ask === 'add' ? { add: true } : ask === 'pick' ? null : ask);
    navigate('accounts', undefined, true);
  }, [ask]);
  const job = data?.switchJob;
  const live = !!data?.agy.running || (!!job && ['starting', 'closing', 'swapping', 'verifying'].includes(job.state));
  useEffect(() => setFast(live), [live]);
  const hostDown = isHostDown(res.error) || (data && !data.hostConnected);
  return (
    <div className="page">
      <PageHeader title={t('accounts.title')} subtitle={t('accounts.subtitle')} updatedAt={res.updatedAt} stale={res.stale} refreshing={res.refreshing} onRefresh={res.reload} />
      {hostDown && !data?.accounts.length ? (
        <HostDownState onRetry={res.reload} />
      ) : res.loading && !data ? (
        <div className="grid-12">
          <Card className="span-8 acct-main">
            <SkeletonRows rows={4} />
          </Card>
          <Card className="span-4 acct-side">
            <SkeletonRows rows={6} />
          </Card>
        </div>
      ) : res.error && !data ? (
        <ErrorState error={res.error} onRetry={res.reload} />
      ) : data ? (
        <div className="grid-12">
          <SwitchBanner data={data} onSwitch={setSwitching} />
          <SuggestionBanner data={data} onSwitch={setSwitching} />
          <CurrentCard data={data} onSwitch={() => setSwitching(null)} />
          <HealthCard />
          <KnownCard data={data} onSwitch={setSwitching} />
          <AutomationCard data={data} />
          <SshCard data={data} />
          <EventsCard data={data} />
          <div className="callout span-12">
            <ShieldCheck />
            <p>{data.vault.supported ? t('accounts.privacy', { where: t(`accounts.vault_${(data.vault.kind ?? 'credential-manager').replace('-', '_')}` as MessageKey) }) : t('accounts.privacyNoVault')}</p>
          </div>
          {data.vault.supported ? (
            <SwitchDialog open={switching !== undefined} data={data} initial={switching} onClose={() => setSwitching(undefined)} />
          ) : (
            <GuideDialog open={switching !== undefined} data={data} onClose={() => setSwitching(undefined)} />
          )}
        </div>
      ) : null}
    </div>
  );
}
