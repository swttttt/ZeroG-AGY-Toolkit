/**
 * Runs `fn` over items, at most `limit` at a time, so the host is never flooded. The results keep
 * the order of `items`; the first failure rejects the whole call (wrap `fn` to keep going, as
 * mapSettled does).
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(0, Math.min(limit, items.length)) }, worker));
  return out;
}

/** mapLimit that goes on past a failure: a failed item's place holds its Error. */
export function mapSettled<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<Array<R | Error>> {
  return mapLimit(items, limit, (item) => fn(item).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error)))));
}
