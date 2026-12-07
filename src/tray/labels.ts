import type { Locale } from '../shared/api.js';
import { ENHANCE_STRINGS } from '../native/enhance-strings.js';
import { DEFAULT_TRAY_LABELS, type TrayLabels } from './state.js';
import { TRAY_LABELS_MORE } from './labels-more.js';

/**
 * The tray / menu-bar helper's texts in every interface language. The helper fills `{x}` by plain
 * replacement (no plural rules), so no text depends on the number's grammatical form.
 * Every locale must have every key (checked by tests/tray.test.ts).
 */
const zhCN: TrayLabels = {
  notSignedIn: '未登录',
  offline: 'ZeroG 未在运行：显示最后已知数据',
  noQuota: '还没有额度数据',
  resetsAt: '{t} 重置',
  readAt: '{t} 读取',
  refreshedAt: '{t} 刷新',
  justNow: '刚刚',
  minutesAgo: '{n} 分钟前',
  hoursAgo: '{n} 小时前',
  daysAgo: '{n} 天前',
  today: '今日：{tokens} tokens',
  todayCost: '今日：{tokens} tokens，约 {cost}',
  switchTo: '切换到',
  accounts: '账号',
  switchNeedsZerog: '打开 Antigravity 后才能切换账号',
  switchUnavailable: '此系统不支持一键切换',
  switching: '正在切换账号…',
  noSavedAccounts: '没有其他已保存登录的账号',
  notSaved: '未保存登录',
  openAntigravity: '打开 Antigravity',
  refresh: '刷新',
  quit: '退出托盘',
  confirmTitle: '切换账号',
  confirmSwitch: 'Antigravity 将关闭并以 {account} 重新打开。现在切换吗？',
  tasksRunning: 'Antigravity 中还有 {n} 个任务在运行，现在切换会中断它们。仍要切换吗？',
  switchButton: '切换',
  cancelButton: '取消',
  ok: '确定',
  switchFailed: '切换没有开始：{reason}',
};

export const TRAY_LABELS: Record<Locale, TrayLabels> = { 'zh-CN': zhCN, en: DEFAULT_TRAY_LABELS, ...TRAY_LABELS_MORE };

export function trayLabels(locale: Locale): TrayLabels {
  return TRAY_LABELS[locale] ?? DEFAULT_TRAY_LABELS;
}

/** Names for the quota windows, the same ones shown inside Antigravity's window. */
export function trayWindowNames(locale: Locale): Record<string, string> {
  const s = ENHANCE_STRINGS[locale] ?? ENHANCE_STRINGS.en;
  return { '5h': s.q5h, weekly: s.qWeekly, daily: s.qDaily };
}
