import { useEffect, useRef } from 'react';
import type { AgentStatesResponse } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { tasksActive, taskNotices, taskSnapshot, type TaskSnapshot } from '../lib/task-notices';
import { useToast } from '../lib/toast';

// Only each conversation's state and the open background tasks, over the Task Center's default window
// (24 hours): not the statistics, timeline and token counts the Task Center itself shows.
const KEY = '/api/agents/states';
/** While something runs or waits, a change is near: check often. */
const ACTIVE_MS = 10_000;
/** All idle: only a new run can start, and the first notice for that is "waiting", which can wait a little. */
const IDLE_MS = 30_000;
const pollMs = (data: AgentStatesResponse | undefined) => (data && tasksActive(data) ? ACTIVE_MS : IDLE_MS);

/**
 * Tells the user when one of Antigravity's own tasks changes state while
 * ZeroG is open: it starts waiting for approval, it stops running, or a
 * background task ends. The first poll is a baseline and never notifies.
 * Polling pauses while the panel is hidden, so whatever changed meanwhile is
 * reported when the user comes back.
 */
export function TaskWatcher() {
  const { t } = useI18n();
  const { settings } = usePrefs();
  const toast = useToast();
  const mode = settings.taskNotify;
  const res = useResource<AgentStatesResponse>(mode === 'off' ? null : KEY, { pollMs, maxAgeMs: ACTIVE_MS });
  const seen = useRef<TaskSnapshot | null>(null);

  useEffect(() => {
    if (mode === 'off') seen.current = null;
  }, [mode]);

  useEffect(() => {
    const data = res.data;
    if (!data || mode === 'off') return;
    const next = taskSnapshot(data);
    const prev = seen.current;
    seen.current = next;
    if (!prev) return;
    for (const n of taskNotices(prev, data, next, mode)) {
      const action = { label: t('tasks.open'), onClick: () => navigate('tasks', { id: n.sessionId }) };
      if (n.kind === 'waiting') toast(t('tasks.notifyWaiting', { title: n.title }), 'warn', action);
      else if (n.kind === 'done') toast(t('tasks.notifyDone', { title: n.title }), n.failed ? 'warn' : 'ok', action);
      else toast(t('tasks.notifyBackgroundDone', { title: n.title }), 'ok', action);
    }
  }, [res.data, mode, t, toast]);

  return null;
}
