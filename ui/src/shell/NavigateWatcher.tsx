import { useEffect } from 'react';
import { ApiError, request } from '../lib/api';

const SEQ_KEY = 'zerog.nav.seq';
const ROUTE = /^[a-z-]*(\?[A-Za-z0-9=&_.%-]*)?$/;

function readSeq(): number {
  try {
    return Number(sessionStorage.getItem(SEQ_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

/**
 * Follows "open in ZeroG" from Antigravity's own window (quick actions,
 * command palette, context popover): the server holds each request for two
 * minutes, so a panel opened right after the click still shows the page.
 */
export function NavigateWatcher() {
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let after = readSeq();
    const loop = async () => {
      while (!stopped) {
        try {
          const next = await request<{ seq: number; route: string | null }>(`/api/native/navigate?after=${after}`);
          if (stopped) return;
          after = next.seq;
          try {
            sessionStorage.setItem(SEQ_KEY, String(after));
          } catch {
            // storage unavailable: a reload may repeat the last request once
          }
          if (next.route !== null && ROUTE.test(next.route)) window.location.hash = `#/${next.route}`;
        } catch (error) {
          // No native bridge in this build or server: nothing to follow.
          if (error instanceof ApiError && error.status === 404) return;
          await new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 15_000);
          });
        }
      }
    };
    void loop();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, []);
  return null;
}
