import type { IndexStatus } from '../../../src/shared/api';
import { postJson } from './api';

/** At most one request to catch up per this long, however many replies show the index behind. */
const CATCH_UP_MS = 15_000;
let lastAsked = 0;

/** The local search index is on and has conversations it has not read, or that changed since. */
export function indexBehind(status: IndexStatus | undefined): boolean {
  return !!status?.enabled && !status.building && (status.indexed < status.sessions || status.stale > 0);
}

/**
 * Asks the service to bring the local search index up to date when a reply shows it behind. The
 * explorer's GETs only read, so the panel asks with a POST (the service also refreshes it every 10
 * minutes on its own); one pass runs at a time there.
 */
export function catchUpIndex(status: IndexStatus | undefined, now = Date.now()): boolean {
  if (!indexBehind(status) || now - lastAsked < CATCH_UP_MS) return false;
  lastAsked = now;
  postJson('/api/explorer/index', { op: 'refresh' }).catch(() => {});
  return true;
}
