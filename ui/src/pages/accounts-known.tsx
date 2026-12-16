import { ArrowLeftRight, Globe, KeyRound, LayoutGrid, List, Pencil, Search, Trash2, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AccountQuotaSnap, AccountRecord, AccountsResponse } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { EmptyState } from '../components/states';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n, type I18n } from '../i18n';
import { planLabel } from '../lib/accounts';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { invalidate } from '../lib/resource';
import { useToast } from '../lib/toast';
import { AccountAvatar, UnsaveSignInDialog, type SwitchStart } from './AccountSwitch';
import { AgyNotice, RefreshQuotaButton, refreshErrorText } from './accounts-auto';
import { fold } from './settings-index';

const ALL = '__all__';
type View = 'list' | 'cards';
type Sort = 'recent' | 'quota';
const VIEW_KEY = 'zerog.accounts.view';

const windowName = (w: string, t: I18n['t']) => (w === '5h' ? t('dashboard.window5h') : w === 'weekly' ? t('dashboard.windowWeekly') : w);
const tone = (remaining: number) => (remaining <= 0 ? 'is-bad' : remaining <= 0.2 ? 'is-warn' : '');
/** Shorter windows first, so every account reads in the same order whatever order the host sent. */
const windowRank = (w: string) => (w === '5h' ? 0 : w === 'weekly' ? 2 : 1);

/** The user's own note and group for an account. */
export function MetaEditor({ rec, groups, onDone }: { rec: AccountRecord; groups: string[]; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState(rec.note ?? '');
  const [group, setGroup] = useState(rec.group ?? '');
  const [proxy, setProxy] = useState(rec.proxy ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await postJson('/api/accounts/meta', { id: rec.id, note: note.trim() ? note : null, group: group.trim() ? group : null, proxy: proxy.trim() ? proxy.trim() : null });
      invalidate('/api/accounts');
      toast(t('common.saved'));
      onDone();
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'bad_proxy' ? t('accounts.proxyBad') : (e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="acct-meta"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label>
        <span>{t('accounts.note')}</span>
        <input className="input input--sm" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('accounts.notePlaceholder')} autoFocus />
      </label>
      <label>
        <span>{t('accounts.group')}</span>
        <input className="input input--sm" value={group} maxLength={40} list="acct-groups" onChange={(e) => setGroup(e.target.value)} placeholder={t('accounts.groupPlaceholder')} />
        <datalist id="acct-groups">
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </label>
      <label title={t('accounts.proxyHint')}>
        <span>{t('accounts.proxy')}</span>
        <input className="input input--sm" value={proxy} maxLength={300} onChange={(e) => setProxy(e.target.value)} placeholder="socks5://127.0.0.1:1080" spellCheck={false} autoCapitalize="off" />
      </label>
      <div className="acct-meta__actions">
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" variant="primary" type="submit" loading={busy}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

/** One window of a reading: its name, a bar, what is left, and whether its reset has passed since. */
function WindowMeter({ label, remaining, resetAt, live, now }: { label: string; remaining: number; resetAt?: string; live: boolean; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const passed = !live && !!resetAt && Date.parse(resetAt) <= now && remaining < 1;
  return (
    <div className="acct-w" title={resetAt ? t('accounts.resetAt', { time: fmt.dateTime(resetAt) }) : undefined}>
      <div className="acct-w__top">
        <span className="acct-w__name">{label}</span>
        <b className={`num ${tone(remaining)}`}>{fmt.pct(remaining, 0)}</b>
      </div>
      <div className={`acct-w__bar ${tone(remaining)}`} aria-hidden="true">
        <i style={{ width: `${Math.round(remaining * 100)}%` }} />
      </div>
      <span className="acct-w__reset">{passed ? <span className="acct-q__est">{t('accounts.resetPassed')}</span> : resetAt ? fmt.until(resetAt, now) : ''}</span>
    </div>
  );
}

/**
 * The account's last reading: every quota group (or the one picked), each window side by side,
 * with the time of the reading. Another account's numbers are as of its last sign-in.
 */
function QuotaBlock({ rec, live, only, now, compact }: { rec: AccountRecord; live: boolean; only: string; now: number; compact?: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const groups = (rec.quota?.groups ?? []).filter((g) => only === ALL || g.name === only);
  if (!rec.quota || !groups.length) return !live && rec.refreshError ? <span className="acct-q__err">{refreshErrorText(rec.refreshError.code, t)}</span> : <span className="subtle">—</span>;
  const windows = (g: AccountQuotaSnap) => (g.windows ? [...g.windows].sort((a, b) => windowRank(a.window) - windowRank(b.window)) : [{ window: '', remaining: g.remaining, ...(g.resetAt ? { resetAt: g.resetAt } : {}) }]);
  return (
    <div className={`acct-qb ${compact ? 'acct-qb--compact' : ''}`}>
      {groups.map((g) => (
        <div key={g.name} className="acct-qb__group">
          {(only === ALL || !compact) && <span className="acct-qb__name">{g.name}</span>}
          <div className="acct-qb__windows">
            {windows(g).map((w) => (
              <WindowMeter key={w.window || 'all'} label={w.window ? windowName(w.window, t) : t('accounts.quotaLeft')} remaining={w.remaining} live={live} now={now} {...(w.resetAt ? { resetAt: w.resetAt } : {})} />
            ))}
          </div>
        </div>
      ))}
      <span className="subtle acct-q__at">{live ? t('accounts.quotaLive') : rec.quota.source === 'agy' ? t('accounts.quotaViaAgy', { time: fmt.relative(rec.quota.at, now) }) : t('accounts.quotaAsOf', { time: fmt.relative(rec.quota.at, now) })}</span>
      {!live && rec.refreshError && rec.refreshError.at >= rec.quota.at && (
        <span className="acct-q__err" title={fmt.dateTime(rec.refreshError.at)}>
          {t('accounts.refreshFailedAt', { time: fmt.relative(rec.refreshError.at, now), reason: refreshErrorText(rec.refreshError.code, t) })}
        </span>
      )}
    </div>
  );
}

/** Remaining quota an account had at its last reading: the picked group's lowest window, or its lowest overall. */
function left(rec: AccountRecord, only: string): number {
  const groups = (rec.quota?.groups ?? []).filter((g) => only === ALL || g.name === only);
  return groups.length ? Math.min(...groups.map((g) => g.remaining)) : -1;
}

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'list';
  } catch {
    return 'list';
  }
}

export function KnownCard({ data, onSwitch }: { data: AccountsResponse; onSwitch: (start: SwitchStart) => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const toast = useToast();
  const [group, setGroup] = useState(ALL);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(readView);
  const [only, setOnly] = useState(ALL);
  const [sort, setSort] = useState<Sort>('recent');
  const [editing, setEditing] = useState<string | null>(null);
  const [forget, setForget] = useState<AccountRecord | null>(null);
  const [unsave, setUnsave] = useState<AccountRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = new Set(data.vault.saved);
  const cur = data.current?.id;

  // Quota groups any account has a reading for, in the order they were first seen.
  const quotaGroups = useMemo(() => [...new Set(data.accounts.flatMap((a) => a.quota?.groups.map((g) => g.name) ?? []))], [data.accounts]);
  useEffect(() => {
    if (group !== ALL && !data.groups.includes(group)) setGroup(ALL);
    if (only !== ALL && !quotaGroups.includes(only)) setOnly(ALL);
  }, [data.groups, group, quotaGroups, only]);
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  }, [view]);

  const rows = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const hits = data.accounts.filter((a) => {
      if (group !== ALL && a.group !== group) return false;
      if (!words.length) return true;
      const hay = fold([a.note, a.masked, a.group, planLabel(a.plan)].filter(Boolean).join(' '));
      return words.every((w) => hay.includes(w));
    });
    if (sort === 'quota') return [...hits].sort((a, b) => left(b, only) - left(a, only));
    return hits;
  }, [data.accounts, group, query, sort, only]);

  const doForget = async () => {
    if (!forget) return;
    setBusy(true);
    try {
      await postJson('/api/accounts/forget', { id: forget.id, confirm: true });
      invalidate('/api/accounts');
      toast(t('accounts.forgotten'));
      setForget(null);
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'active_account' ? t('accounts.forgetActive') : (e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const actions = (r: AccountRecord) => (
    <>
      {r.id !== cur && saved.has(r.id) && (
        <Button size="sm" icon={ArrowLeftRight} onClick={() => onSwitch(r.id)}>
          {t('accounts.switchTo')}
        </Button>
      )}
      <RefreshQuotaButton rec={r} data={data} />
      <Button size="sm" variant="ghost" iconOnly icon={Pencil} aria-label={t('accounts.editMeta')} title={t('accounts.editMeta')} onClick={() => setEditing(editing === r.id ? null : r.id)} />
      {saved.has(r.id) && <Button size="sm" variant="ghost" iconOnly icon={KeyRound} aria-label={t('accounts.unsave')} title={t('accounts.unsave')} onClick={() => setUnsave(r)} />}
      {r.id !== cur && <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={t('accounts.forget')} title={t('accounts.forget')} onClick={() => setForget(r)} />}
    </>
  );

  const marks = (r: AccountRecord) => (
    <>
      {r.id === cur && <Badge tone="ok">{t('accounts.thisAccount')}</Badge>}
      {saved.has(r.id) && (
        <span className="acct-key" title={t('accounts.oneClickOnHint')} aria-label={t('accounts.oneClickOn')}>
          <KeyRound aria-hidden />
        </span>
      )}
      {r.proxy && (
        <span className="acct-key" title={t('accounts.proxyOn', { proxy: r.proxy })} aria-label={t('accounts.proxyOn', { proxy: r.proxy })}>
          <Globe aria-hidden />
        </span>
      )}
      {r.group && <Badge>{r.group}</Badge>}
    </>
  );

  const searching = query.trim() !== '';
  const many = data.accounts.length > 1;

  return (
    <Card
      title={t('accounts.known')}
      icon={Users}
      className="span-12"
      actions={
        data.groups.length ? (
          <Segmented<string> value={group} options={[{ value: ALL, label: t('accounts.allGroups') }, ...data.groups.map((g) => ({ value: g, label: g }))]} onChange={setGroup} label={t('accounts.group')} />
        ) : undefined
      }
    >
      <p className="subtle acct-known__note">{t('accounts.knownNote')}</p>
      {data.vault.supported && data.vault.saved.some((id) => id !== cur) && <AgyNotice agy={data.agy} />}
      {many && (
        <div className="acct-tools">
          <label className="search acct-tools__search">
            <Search />
            <input className="input input--sm" type="search" value={query} placeholder={t('accounts.search')} aria-label={t('accounts.search')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && query && (e.preventDefault(), setQuery(''))} />
            {searching && (
              <button type="button" className="settings__clear" onClick={() => setQuery('')} aria-label={t('settings.searchClear')}>
                <X />
              </button>
            )}
          </label>
          {quotaGroups.length > 1 && (
            <select className="select select--sm" value={only} onChange={(e) => setOnly(e.target.value)} aria-label={t('accounts.quotaFilter')}>
              <option value={ALL}>{t('accounts.quotaAll')}</option>
              {quotaGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
          <select className="select select--sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('accounts.sort')}>
            <option value="recent">{t('accounts.sortRecent')}</option>
            <option value="quota">{t('accounts.sortQuota')}</option>
          </select>
          <Segmented<View>
            value={view}
            onChange={setView}
            label={t('accounts.view')}
            options={[
              { value: 'list', label: t('accounts.viewList'), icon: List },
              { value: 'cards', label: t('accounts.viewCards'), icon: LayoutGrid },
            ]}
          />
        </div>
      )}
      {!rows.length ? (
        <EmptyState icon={Users} title={searching ? t('accounts.searchEmpty', { q: query.trim() }) : t('accounts.knownEmpty')} />
      ) : view === 'cards' ? (
        <ul className="acct-cards">
          {rows.map((r) => (
            <li key={r.id} className={`acct-card ${r.id === cur ? 'is-current' : ''}`}>
              <div className="acct-card__head">
                <AccountAvatar rec={r} size={34} />
                <div className="acct-card__who">
                  <span className="acct-card__name">{r.note || r.masked}</span>
                  <span className="subtle acct-card__sub">{r.note ? r.masked : (planLabel(r.plan) ?? '')}</span>
                </div>
                <div className="acct-card__marks">{marks(r)}</div>
              </div>
              <div className="acct-card__meta">
                <div>
                  {r.note && planLabel(r.plan) && <span>{planLabel(r.plan)}</span>}
                  <span title={fmt.dateTime(r.lastSeen)}>{r.id === cur ? t('accounts.now') : t('accounts.seenAgo', { time: fmt.relative(r.lastSeen, now) })}</span>
                  <span title={t('accounts.daysHint', { since: fmt.dateTime(r.firstSeen) })}>{t('accounts.daysUsed', { n: r.days.length })}</span>
                </div>
              </div>
              <QuotaBlock rec={r} live={r.id === cur} only={only} now={now} />
              {editing === r.id && <MetaEditor rec={r} groups={data.groups} onDone={() => setEditing(null)} />}
              <div className="acct-card__act">{actions(r)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="table acct-table">
            <thead>
              <tr>
                <th>{t('accounts.colAccount')}</th>
                <th>{t('accounts.colPlan')}</th>
                <th>{only === ALL ? t('accounts.colQuota') : only}</th>
                <th>{t('accounts.colLastSeen')}</th>
                <th className="num">{t('accounts.colDays')}</th>
                <th aria-label={t('accounts.colActions')} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.id === cur ? 'is-current' : ''}>
                  <td>
                    <div className="acct-table__who">
                      <span>{r.note || r.masked}</span>
                      {marks(r)}
                    </div>
                    {r.note && <div className="subtle">{r.masked}</div>}
                    {editing === r.id && <MetaEditor rec={r} groups={data.groups} onDone={() => setEditing(null)} />}
                  </td>
                  <td>{planLabel(r.plan) ?? <span className="subtle">—</span>}</td>
                  <td>
                    <QuotaBlock rec={r} live={r.id === cur} only={only} now={now} compact />
                  </td>
                  <td title={fmt.dateTime(r.lastSeen)}>{r.id === cur ? t('accounts.now') : fmt.relative(r.lastSeen, now)}</td>
                  <td className="num" title={t('accounts.daysHint', { since: fmt.dateTime(r.firstSeen) })}>
                    {fmt.num(r.days.length)}
                  </td>
                  <td className="acct-table__act">{actions(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog open={!!forget} title={t('accounts.forgetTitle')} confirmLabel={t('accounts.forget')} cancelLabel={t('common.cancel')} danger busy={busy} onConfirm={() => void doForget()} onClose={() => setForget(null)}>
        <p>{t('accounts.forgetBody', { account: forget ? forget.note || forget.masked : '' })}</p>
        {forget && saved.has(forget.id) && <p>{t('accounts.forgetSaved')}</p>}
      </ConfirmDialog>
      <UnsaveSignInDialog rec={unsave} onClose={() => setUnsave(null)} />
    </Card>
  );
}

