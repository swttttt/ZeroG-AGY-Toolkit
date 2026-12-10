// Helpers shared by the Workbench page and its parts (workbench-chat, workbench-cli, workbench-runs).
import type { BuiltinCliTarget, PromptInsertResult } from '../../../src/shared/api';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, copyText, postJson } from '../lib/api';
import { useToast } from '../lib/toast';

/** The local CLI agents ZeroG knows by name, in the order the target picker lists them. */
export const BUILTIN_CLIS: readonly { id: BuiltinCliTarget; label: string }[] = [
  { id: 'codex', label: 'Codex CLI' },
  { id: 'claude', label: 'Claude Code CLI' },
  { id: 'gemini', label: 'Gemini CLI' },
  { id: 'agy', label: 'Antigravity CLI (agy)' },
];

/** What the target picker points at: a custom API model (a chat) or a CLI agent (a subagent run). */
export type Selection =
  | { kind: 'provider'; providerId: string }
  | { kind: 'cli'; target: BuiltinCliTarget }
  | { kind: 'custom'; cliId: string };

/** A picker value: `provider:<id>`, `cli:<target>` or `custom:<id>`. */
export function parseSelection(val: string): Selection | null {
  if (val.startsWith('provider:')) return { kind: 'provider', providerId: val.slice('provider:'.length) };
  if (val.startsWith('cli:')) return { kind: 'cli', target: val.slice('cli:'.length) as BuiltinCliTarget };
  if (val.startsWith('custom:')) return { kind: 'custom', cliId: val.slice('custom:'.length) };
  return null;
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : String(error);
}

const INSERT_FAILED: Record<NonNullable<PromptInsertResult['reason']>, MessageKey> = {
  'no-window': 'prompts.insertNoWindow',
  off: 'prompts.insertOff',
  'no-input': 'prompts.insertNoInput',
  failed: 'prompts.insertFailed',
};

/** Puts a text into Antigravity's prompt box, or copies it when that cannot be done, and says which. */
export function useInsertIntoAgy(): (text: string) => Promise<void> {
  const { t } = useI18n();
  const toast = useToast();
  return async (text) => {
    let r: PromptInsertResult;
    try {
      r = await postJson<PromptInsertResult>('/api/prompts/insert', { text });
    } catch {
      r = { inserted: false, reason: 'failed' };
    }
    if (r.inserted) {
      toast(t('prompts.inserted'), 'ok');
      return;
    }
    const why = t(INSERT_FAILED[r.reason ?? 'failed']);
    try {
      await copyText(text);
      toast(`${why} ${t('prompts.copiedInstead')}`, 'warn');
    } catch {
      toast(why, 'bad');
    }
  };
}
