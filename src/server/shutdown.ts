/**
 * The order of a clean exit: stop what keeps working, wait for what still has to be written,
 * close the server, end. Bounded: whatever has not finished after `limitMs` is left behind and
 * the process ends anyway (a hung write must never keep Antigravity waiting on its sidecar).
 */
export interface ShutdownSteps {
  /** Timers, watchers, background jobs: stopped at once. */
  stop: () => void;
  /** Waited for together, within the limit: writes still waiting for their debounce, and the like. */
  settle: () => readonly Promise<unknown>[];
  /** Closes the server and calls back once it has (open connections keep it waiting). */
  close: (done: () => void) => void;
  exit: (code: number) => void;
  /** Default two seconds. */
  limitMs?: number;
}

export async function shutDown(steps: ShutdownSteps): Promise<void> {
  const limit = setTimeout(() => steps.exit(0), steps.limitMs ?? 2000);
  limit.unref?.();
  try {
    steps.stop();
  } catch {
    // Stopping is best effort; what follows still runs.
  }
  // Without this wait the process would end at once when no connection is open, and the writes
  // still waiting for their debounce would be lost.
  await Promise.allSettled(steps.settle());
  steps.close(() => {
    clearTimeout(limit);
    steps.exit(0);
  });
}
