import { PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { memo } from 'react';
import type { MetaResponse } from '../../../src/shared/api';
import { Dot, Kbd } from '../components/ui';
import { useI18n } from '../i18n';
import { useResource } from '../lib/resource';
import { href, type PageId } from '../lib/router';
import { AccountMenu } from './AccountMenu';
import { Logo } from './Logo';
import { useUpdate } from '../lib/update';
import { NAV, SETTINGS_ITEM, UPDATES_ITEM, type NavItem } from './nav';

function Item({ item, active, collapsed, badge }: { item: NavItem; active: boolean; collapsed: boolean; badge?: string }) {
  const { t } = useI18n();
  const Icon = item.icon;
  const label = t(item.label);
  return (
    <a className={`nav-item ${active ? 'is-active' : ''}`} href={href(item.id)} aria-current={active ? 'page' : undefined} title={collapsed ? (badge ? `${label} · ${badge}` : label) : undefined}>
      <Icon className="nav-item__icon" />
      <span className="nav-item__label">{label}</span>
      {badge && (
        <span className="nav-item__badge" aria-label={badge}>
          {badge}
        </span>
      )}
    </a>
  );
}

/** The update center sits at the foot; only a new version or a finished install earns it a mark. */
function UpdatesItem({ active, collapsed }: { active: boolean; collapsed: boolean }) {
  const { t } = useI18n();
  const { status } = useUpdate();
  const badge = status?.phase === 'ready' || status?.available ? t('update.sidebarBadge') : undefined;
  return <Item item={UPDATES_ITEM} active={active} collapsed={collapsed} {...(badge ? { badge } : {})} />;
}

/** Memoised: its props only change with the page or the fold, not when the palette opens. */
export const Sidebar = memo(function Sidebar({ page, collapsed, onToggle, onSearch }: { page: PageId; collapsed: boolean; onToggle: () => void; onSearch: () => void }) {
  const { t } = useI18n();
  const meta = useResource<MetaResponse>('/api/meta', { pollMs: 15_000 });
  const host = meta.data?.host;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar__brand">
        <span className="sidebar__logo">
          <Logo />
        </span>
        <span className="sidebar__name">
          ZeroG<span className="sidebar__sub">AGY Toolkit</span>
        </span>
        <button className="btn btn--ghost btn--icon btn--sm sidebar__toggle" onClick={onToggle} title={collapsed ? t('nav.expand') : t('nav.collapse')} aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}>
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </div>

      <button className="sidebar__search" onClick={onSearch} title={t('nav.search')}>
        <Search />
        <span className="sidebar__search-label">{t('nav.search')}</span>
        <span className="sidebar__search-kbd">
          <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <nav className="sidebar__nav">
        {NAV.map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-group__label">{t(group.label)}</div>
            {group.items.map((item) => (
              <Item key={item.id} item={item} active={page === item.id} collapsed={collapsed} />
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar__foot">
        <AccountMenu collapsed={collapsed} />
        <UpdatesItem active={page === 'updates'} collapsed={collapsed} />
        <Item item={SETTINGS_ITEM} active={page === 'settings'} collapsed={collapsed} />
        <a className="host-pill" href={href('settings', { section: 'diagnostics' })} title={host?.lsVersion ? t('status.lsVersion', { version: host.lsVersion }) : undefined}>
          <Dot tone={!host ? undefined : host.connected ? 'ok' : 'bad'} live={host?.connected} />
          <span className="host-pill__text truncate">
            {!host ? t('status.checking') : host.connected ? t('status.connected') : t('status.disconnected')}
            {host?.connected && host.lsVersion && <span className="host-pill__ver"> · {host.lsVersion}</span>}
          </span>
        </a>
      </div>
    </aside>
  );
});
