// Labels, icons and small pieces shared by the Task Center page and its parts (tasks-timeline, tasks-row, tasks-detail, tasks-tabs, tasks-side).
import { Ban, CheckCircle2, CircleDot, FileText, Globe, Hand, ListChecks, Loader2, PenLine, Plug, Search, Terminal, Wrench, XCircle, type LucideIcon } from 'lucide-react';
import type { AgentState, StepState, ToolKind } from '../../../src/shared/api';
import { Dot } from '../components/ui';
import type { MessageKey } from '../i18n';

export const KIND_ICON: Record<ToolKind, LucideIcon> = {
  command: Terminal,
  read: FileText,
  edit: PenLine,
  search: Search,
  browser: Globe,
  mcp: Plug,
  plan: ListChecks,
  other: Wrench,
};
export const KINDS = Object.keys(KIND_ICON) as ToolKind[];
export const KIND_KEY: Record<ToolKind, MessageKey> = {
  command: 'tasks.kindCommand',
  read: 'tasks.kindRead',
  edit: 'tasks.kindEdit',
  search: 'tasks.kindSearch',
  browser: 'tasks.kindBrowser',
  mcp: 'tasks.kindMcp',
  plan: 'tasks.kindPlan',
  other: 'tasks.kindOther',
};
export const STEP_KEY: Record<StepState, MessageKey> = {
  done: 'tasks.stepDone',
  running: 'tasks.stepRunning',
  waiting: 'tasks.stepWaiting',
  pending: 'tasks.stepPending',
  cancelled: 'tasks.stepCancelled',
  error: 'tasks.stepError',
};
export const STATE_KEY: Record<AgentState, MessageKey> = { running: 'tasks.stateRunning', waiting: 'tasks.stateWaiting', idle: 'tasks.stateIdle' };

export function workspaceName(path?: string): string | undefined {
  return path?.split(/[\\/]/).filter(Boolean).pop();
}

export function StateDot({ state }: { state: AgentState }) {
  return <Dot tone={state === 'running' ? 'ok' : state === 'waiting' ? 'warn' : undefined} live={state !== 'idle'} />;
}

export function StepIcon({ state }: { state: StepState }) {
  const Icon = state === 'done' ? CheckCircle2 : state === 'running' ? Loader2 : state === 'waiting' ? Hand : state === 'pending' ? CircleDot : state === 'cancelled' ? Ban : XCircle;
  return <Icon className={`step-icon step-icon--${state}`} aria-hidden />;
}
