import type { AgentState, AgentStatesResponse, StepState, TaskNotify } from '../../../src/shared/api';

const OPEN: ReadonlySet<StepState> = new Set(['running', 'pending', 'waiting']);

/** What the watcher remembers between two polls of /api/agents/states. */
export interface TaskSnapshot {
  agents: Map<string, AgentState>;
  tasks: Map<string, { sessionId: string; title?: string; command?: string }>;
}

export type TaskNotice =
  | { kind: 'waiting'; sessionId: string; title: string }
  | { kind: 'done'; sessionId: string; title: string; failed: boolean }
  | { kind: 'background'; sessionId: string; title: string };

/** Something can still change state: a conversation runs or waits, or a background task is open. */
export function tasksActive(data: AgentStatesResponse): boolean {
  return data.agents.some((a) => a.state !== 'idle') || data.background.some((b) => OPEN.has(b.state));
}

export function taskSnapshot(data: AgentStatesResponse): TaskSnapshot {
  return {
    agents: new Map(data.agents.map((a) => [a.id, a.state])),
    tasks: new Map(data.background.filter((b) => OPEN.has(b.state)).map((b) => [b.id, { sessionId: b.sessionId, title: b.title, command: b.command }])),
  };
}

/**
 * Notices for real state changes between two polls of the host's run status.
 * Nothing is guessed: a conversation that was not seen before only notifies
 * if it is already waiting for approval, and a background task is reported
 * done only after it was seen open and is now gone or finished.
 */
export function taskNotices(prev: TaskSnapshot, data: AgentStatesResponse, next: TaskSnapshot, mode: TaskNotify): TaskNotice[] {
  if (mode === 'off') return [];
  const out: TaskNotice[] = [];
  for (const a of data.agents) {
    const before = prev.agents.get(a.id);
    if (a.state === 'waiting' && before !== 'waiting') {
      out.push({ kind: 'waiting', sessionId: a.id, title: a.title });
    } else if (mode === 'all' && a.state === 'idle' && before !== undefined && before !== 'idle') {
      out.push({ kind: 'done', sessionId: a.id, title: a.title, failed: a.current?.state === 'error' || a.current?.state === 'cancelled' });
    }
  }
  if (mode === 'all') {
    for (const [id, task] of prev.tasks) {
      if (!next.tasks.has(id)) out.push({ kind: 'background', sessionId: task.sessionId, title: task.title ?? task.command ?? id });
    }
  }
  return out;
}
