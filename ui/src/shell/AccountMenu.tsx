import { Check, ChevronsUpDown, Plus, Users } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { AccountRecord, AccountsResponse } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { planLabel } from '../lib/accounts';
import { useFmt, useNow } from '../lib/hooks';
import { useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { AccountAvatar, accountLabel, lowestLeft } from '../pages/AccountSwitch';

/** The same reading the account watcher keeps fresh: one request serves both. */
const POLL_MS = 60_000;
const MAX_ROWS = 6;

/**
 * The signed-in account at the foot of the sidebar. Opening it lists the other accounts with
 * their last quota reading; picking one goes to the account center's confirm step, which
 * names what a switch restarts and interrupts. Nothing switches from here directly.
 */
export function AccountMenu({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const res = useResource<AccountsResponse>('/api/accounts', { pollMs: POLL_MS, maxAgeMs: POLL_MS });
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = 288;
    // Right to left, the sidebar is on the right: the menu grows from the button's right edge, and a folded sidebar's menu opens to its left.
    const rtl = document.documentElement.dir === 'rtl';
    const vw = document.documentElement.clientWidth || window.innerWidth;
    setPos(
      collapsed
        ? { ...(rtl ? { right: vw - r.left + 8 } : { left: r.right + 8 }), bottom: Math.max(8, window.innerHeight - r.bottom), width }
        : { ...(rtl ? { right: vw - r.right } : { left: r.left }), bottom: window.innerHeight - r.top + 6, width: Math.max(r.width, width) },
    );
  }, [collapsed]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
    items()[0]?.focus();
    const down = (e: MouseEvent) => {
      const el = e.target as Node;
      if (!menu.current?.contains(el) && !btn.current?.contains(el)) setOpen(false);
    };
    // The panel losing focus (a click into Antigravity) closes the menu like a click outside it.
    const blur = () => setOpen(false);
    window.addEventListener('mousedown', down);
    window.addEventListener('resize', place);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('resize', place);
      window.removeEventListener('blur', blur);
    };
  }, [open, place]);

  const data = res.data;
  if (!data) return null;
  const cur = data.current ? data.accounts.find((a) => a.id === data.current?.id) : undefined;
  const saved = new Set(data.vault.saved);
  const others = data.accounts
    .filter((a) => a.id !== cur?.id)
    .sort((a, b) => Number(saved.has(b.id)) - Number(saved.has(a.id)) || b.lastSeen.localeCompare(a.lastSeen));
  const shown = others.slice(0, MAX_ROWS);
  const name = cur ? accountLabel(cur, '') : t('accounts.h_planSignedOut');
  const close = (focus = true) => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };
  const go = (params?: Record<string, string>) => {
    close(false);
    navigate('accounts', params);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  const row = (r: AccountRecord) => {
    const ready = saved.has(r.id);
    const left = lowestLeft(r);
    const sub = !data.vault.supported || ready ? (r.quota ? t('accounts.pickLeftAt', { time: fmt.relative(r.quota.at, now) }) : (planLabel(r.plan) ?? '')) : t('accounts.pickNeedsLogin');
    return (
      <button
        key={r.id}
        type="button"
        role="menuitem"
        className="acct-menu__item"
        aria-disabled={data.vault.supported && !ready ? true : undefined}
        title={data.vault.supported && !ready ? t('accounts.pickNeedsLoginHint') : undefined}
        onClick={() => {
          if (data.vault.supported && !ready) return;
          go({ switch: data.vault.supported ? r.id : 'pick' });
        }}
      >
        <AccountAvatar rec={r} size={26} />
        <span className="acct-menu__who">
          <span className="acct-menu__name">{accountLabel(r, '')}</span>
          {sub && <span className="acct-menu__sub">{sub}</span>}
        </span>
        {left !== undefined && (!data.vault.supported || ready) && (
          <span className={`acct-menu__left num${left <= 0.05 ? ' is-bad' : left <= 0.2 ? ' is-warn' : ''}`}>{t('accounts.pickLeft', { pct: fmt.pct(left, 0) })}</span>
        )}
      </button>
    );
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`acct-menu__btn${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={collapsed ? name : undefined}
        aria-label={t('nav.accountMenu', { account: name })}
        onClick={() => setOpen((o) => !o)}
      >
        {cur ? <AccountAvatar rec={cur} size={24} /> : <span className="acct-av acct-av--none" aria-hidden style={{ width: 24, height: 24 }} />}
        <span className="acct-menu__btn-text">
          <span className="acct-menu__btn-name truncate">{name}</span>
          {cur && planLabel(cur.plan) && <span className="acct-menu__btn-sub truncate">{planLabel(cur.plan)}</span>}
        </span>
        <ChevronsUpDown className="acct-menu__btn-icon" aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={menu} className={`acct-menu${collapsed ? ' is-side' : ''}`} role="menu" aria-label={t('accounts.switchTitle')} style={pos} onKeyDown={onKey}>
            {cur && (
              <button type="button" role="menuitem" className="acct-menu__item is-current" onClick={() => go()}>
                <AccountAvatar rec={cur} size={26} />
                <span className="acct-menu__who">
                  <span className="acct-menu__name">{accountLabel(cur, '')}</span>
                  <span className="acct-menu__sub">{[cur.note ? cur.masked : '', planLabel(cur.plan) ?? ''].filter(Boolean).join(' · ') || t('accounts.pickCurrent')}</span>
                </span>
                <Check className="acct-menu__check" aria-label={t('accounts.pickCurrent')} />
              </button>
            )}
            {shown.length > 0 && <div className="acct-menu__sep" role="separator" />}
            {shown.map(row)}
            <div className="acct-menu__sep" role="separator" />
            <button type="button" role="menuitem" className="acct-menu__item acct-menu__item--cmd" onClick={() => go({ switch: data.vault.supported ? 'add' : 'pick' })}>
              <Plus aria-hidden />
              <span>{t('accounts.pickAdd')}</span>
            </button>
            <button type="button" role="menuitem" className="acct-menu__item acct-menu__item--cmd" onClick={() => go()}>
              <Users aria-hidden />
              <span>{others.length > shown.length ? t('nav.accountMore', { n: others.length - shown.length }) : t('accounts.title')}</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
