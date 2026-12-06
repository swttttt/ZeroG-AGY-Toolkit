import { readFile } from 'node:fs/promises';
import { transcriptPath } from '../host/paths.js';

export interface TranscriptStats {
  /** step_index → ISO timestamp */
  stepTimes: Map<number, string>;
  steps: number;
  userInputs: number;
  toolCalls: number;
  errors: number;
  checkpoints: number;
}

const EMPTY = (): TranscriptStats => ({ stepTimes: new Map(), steps: 0, userInputs: 0, toolCalls: 0, errors: 0, checkpoints: 0 });

/**
 * Parses the host's transcript.jsonl (one step per line). Read-only; a
 * missing or partly-written file yields whatever lines parse cleanly.
 */
export function parseTranscript(text: string): TranscriptStats {
  const stats = EMPTY();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let step: Record<string, unknown>;
    try {
      step = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const index = typeof step.step_index === 'number' ? step.step_index : undefined;
    const created = typeof step.created_at === 'string' ? step.created_at : undefined;
    if (index !== undefined && created) stats.stepTimes.set(index, created);
    stats.steps++;
    switch (step.type) {
      case 'USER_INPUT':
        stats.userInputs++;
        break;
      case 'ERROR_MESSAGE':
        stats.errors++;
        break;
      case 'CHECKPOINT':
        stats.checkpoints++;
        break;
    }
    if (Array.isArray(step.tool_calls)) stats.toolCalls += step.tool_calls.length;
  }
  return stats;
}

export async function readTranscript(appDataDir: string, sessionId: string): Promise<TranscriptStats> {
  try {
    return parseTranscript(await readFile(transcriptPath(appDataDir, sessionId), 'utf8'));
  } catch {
    return EMPTY();
  }
}
