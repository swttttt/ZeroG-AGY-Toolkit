import {
  AppWindow,
  ArrowUpCircle,
  BatteryMedium,
  BookOpen,
  Bot,
  ChartColumn,
  FolderGit2,
  Gauge,
  Layers,
  MessagesSquare,
  Settings,
  Sparkles,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { MessageKey } from '../i18n';
import type { PageId } from '../lib/router';

export interface NavItem {
  id: PageId;
  icon: LucideIcon;
  label: MessageKey;
}

export interface NavGroup {
  label: MessageKey;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: 'nav.groupOverview', items: [{ id: 'dashboard', icon: Gauge, label: 'nav.dashboard' }] },
  {
    label: 'nav.groupIntelligence',
    items: [
      { id: 'usage', icon: ChartColumn, label: 'nav.usage' },
      { id: 'context', icon: Layers, label: 'nav.context' },
      { id: 'quota', icon: BatteryMedium, label: 'nav.quota' },
      { id: 'sessions', icon: MessagesSquare, label: 'nav.sessions' },
      { id: 'tasks', icon: Bot, label: 'nav.tasks' },
    ],
  },
  {
    label: 'nav.groupManage',
    items: [
      { id: 'accounts', icon: UserRound, label: 'nav.accounts' },
      { id: 'instances', icon: AppWindow, label: 'nav.instances' },
      { id: 'workspace', icon: FolderGit2, label: 'nav.workspace' },
    ],
  },
  {
    label: 'nav.groupTools',
    items: [
      { id: 'workbench', icon: Sparkles, label: 'nav.workbench' },
      { id: 'prompts', icon: BookOpen, label: 'nav.prompts' },
    ],
  },
];

export const SETTINGS_ITEM: NavItem = { id: 'settings', icon: Settings, label: 'nav.settings' };
export const UPDATES_ITEM: NavItem = { id: 'updates', icon: ArrowUpCircle, label: 'nav.updates' };

export const ALL_ITEMS: NavItem[] = [...NAV.flatMap((g) => g.items), UPDATES_ITEM, SETTINGS_ITEM];
