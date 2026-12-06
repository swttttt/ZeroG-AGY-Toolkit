import type { GeneratorMetadata } from '../src/host/schemas';
import type { SessionSummary } from '../src/shared/api';

export const SESSION_ID = '11111111-2222-4333-8444-555555555555';

export function session(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return { id: SESSION_ID, title: 'Refactor auth', status: 'IDLE', running: false, stepCount: 12, workspaces: ['/work/app'], modifiedAt: '2026-12-05T10:00:00.000Z', ...overrides };
}

interface Gen {
  step: number;
  input?: number;
  cacheRead?: number;
  output?: number;
  thinking?: number;
  used?: number;
  max?: number;
  model?: string;
  ttft?: number;
  checkpoint?: number;
  groups?: { name: string; type: string; numTokens: number; children?: { name: string; numTokens: number }[] }[];
}

/** Generator metadata in the shape the schema produces (already parsed). */
export function metadata(gens: Gen[]): GeneratorMetadata {
  return {
    generatorMetadata: gens.map((g) => ({
      stepIndices: [g.step],
      chatModel: {
        usage: {
          model: g.model ?? 'gemini-test-pro',
          inputTokens: g.input ?? 0,
          outputTokens: g.output ?? 0,
          thinkingOutputTokens: g.thinking ?? 0,
          responseOutputTokens: (g.output ?? 0) - (g.thinking ?? 0),
          cacheReadTokens: g.cacheRead ?? 0,
        },
        responseModel: g.model ?? 'gemini-test-pro',
        timeToFirstToken: g.ttft,
        streamingDuration: undefined,
        chatStartMetadata: {
          checkpointIndex: g.checkpoint ?? 0,
          contextWindowMetadata: {
            estimatedTokensUsed: g.used ?? 0,
            maxContextTokens: g.max ?? 0,
            tokenBreakdown: g.groups ? { groups: g.groups.map((x) => ({ ...x, children: x.children })) } : undefined,
          },
        },
        retryInfos: [{}],
      },
    })),
  } as GeneratorMetadata;
}
