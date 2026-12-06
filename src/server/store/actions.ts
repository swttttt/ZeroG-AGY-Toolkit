import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AgentAction } from '../../shared/api.js';
import { writeFileAtomic } from './atomic.js';

const KEEP = 500;

/**
 * Record of every write action ZeroG performed on the user's behalf
 * (stopping agents in actions.json; native-UI launch changes in
 * native-actions.json). Holds ids and outcomes only, never content.
 * The whole file is rewritten atomically, so it is never half-written.
 */
export class ActionLog<T extends { id: string; at: string } = AgentAction> {
  private readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string, fileName = 'actions.json') {
    this.file = join(dataDir, fileName);
  }

  async list(limit = 100): Promise<T[]> {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as { actions?: T[] };
      return (parsed.actions ?? []).slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  record(entry: Omit<T, 'id' | 'at'>): Promise<T> {
    const action = { id: randomUUID(), at: new Date().toISOString(), ...entry } as T;
    const write = this.queue.then(async () => {
      const current = (await this.list(KEEP)).reverse();
      current.push(action);
      await writeFileAtomic(this.file, JSON.stringify({ version: 1, actions: current.slice(-KEEP) }, null, 2));
      return action;
    });
    this.queue = write.catch(() => {});
    return write;
  }
}
