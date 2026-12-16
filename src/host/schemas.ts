import { z } from 'zod';

/**
 * Lenient schemas for the language server's Connect JSON.
 *
 * The host serialises protobuf with proto3 JSON rules: int64 arrives as a
 * string, and fields holding their default value (0, "", false) are omitted.
 * Missing numeric fields therefore mean 0, not "unknown". Unknown fields are
 * stripped so a host upgrade that adds fields never breaks parsing.
 */

const int64 = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === '') return 0;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  });

const fraction = z
  .number()
  .optional()
  .transform((v) => (v === undefined ? 0 : Math.min(1, Math.max(0, v))));

/** "6.041844400s" → 6041.8444 ms. Undefined when absent or malformed. */
export function parseDurationMs(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)s$/.exec(value.trim());
  if (!match) return undefined;
  return Number(match[1]) * 1000;
}

const duration = z.string().optional().transform(parseDurationMs);

const QuotaInfo = z.object({ remainingFraction: fraction, resetTime: z.string().optional() });

export const AuthStatusResponse = z.object({
  authResult: z.object({ hasValidAuth: z.boolean().optional(), grantedScopes: z.array(z.string()).optional() }).optional(),
});

export const UserStatusResponse = z.object({
  userStatus: z
    .object({
      name: z.string().optional(),
      email: z.string().optional(),
      profilePictureUrl: z.string().optional(),
      planStatus: z
        .object({
          planInfo: z
            .object({
              planName: z.string().optional(),
              teamsTier: z.string().optional(),
              cascadeWebSearchEnabled: z.boolean().optional(),
              browserEnabled: z.boolean().optional(),
              canAllowCascadeInBackground: z.boolean().optional(),
              knowledgeBaseEnabled: z.boolean().optional(),
              defaultTeamConfig: z.object({ allowMcpServers: z.boolean().optional(), allowAutoRunCommands: z.boolean().optional() }).optional(),
            })
            .optional(),
        })
        .optional(),
      userTier: z.object({ id: z.string().optional(), name: z.string().optional() }).optional(),
      cascadeModelConfigData: z
        .object({
          clientModelConfigs: z
            .array(
              z.object({
                label: z.string().optional(),
                modelId: z.string().optional(),
                quotaInfo: QuotaInfo.optional(),
                supportsImages: z.boolean().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

const quotaSummary = (remainingFraction: z.ZodType<number>) => z.object({
  response: z
    .object({
      groups: z
        .array(
          z.object({
            displayName: z.string().optional(),
            description: z.string().optional(),
            buckets: z
              .array(
                z.object({
                  bucketId: z.string().optional(),
                  disabled: z.boolean().optional(),
                  displayName: z.string().optional(),
                  window: z.string().optional(),
                  remainingFraction,
                  resetTime: z.string().optional(),
                }),
              )
              .optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export const QuotaSummaryResponse = quotaSummary(fraction);
// Saved readings can drive a switch. Reject malformed fractions instead of clamping them.
export const SavedQuotaSummaryResponse = quotaSummary(z.number().min(0).max(1).default(0));

export const AvailableModelsResponse = z.object({
  response: z
    .object({
      models: z
        .record(
          z.string(),
          z.object({
            displayName: z.string().optional(),
            supportsImages: z.boolean().optional(),
            supportsThinking: z.boolean().optional(),
            recommended: z.boolean().optional(),
            maxTokens: int64,
            maxOutputTokens: int64,
            quotaInfo: QuotaInfo.optional(),
            apiProvider: z.string().optional(),
            modelProvider: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

const Workspace = z.object({ workspaceFolderAbsoluteUri: z.string().optional() });

export const TrajectoriesResponse = z.object({
  trajectorySummaries: z
    .record(
      z.string(),
      z.object({
        summary: z.string().optional(),
        stepCount: int64,
        status: z.string().optional(),
        createdTime: z.string().optional(),
        lastModifiedTime: z.string().optional(),
        lastUserInputTime: z.string().optional(),
        workspaces: z.array(Workspace).optional(),
        annotations: z.object({ title: z.string().optional(), starred: z.boolean().optional(), pinned: z.boolean().optional(), archived: z.boolean().optional(), tags: z.array(z.string()).optional(), lastUserViewTime: z.string().optional() }).optional(),
        // CORTEX_TRAJECTORY_TYPE_…: side questions and commit messages are not in the conversation list.
        trajectoryType: z.string().optional(),
        trajectoryMetadata: z
          .object({
            projectId: z.string().optional(),
            rootConversationId: z.string().optional(),
            // The conversation that started this one: a subagent's, a swarm worker's, a side question's.
            parentConversationId: z.string().optional(),
            // Set on a subagent: the role the agent that started it gave it.
            subagentSpec: z.object({ typeName: z.string().optional(), role: z.string().optional() }).optional(),
            isBattleModeFork: z.boolean().optional(),
            sourceMetadata: z.object({ hideFromConversationList: z.boolean().optional() }).optional(),
          })
          .optional(),
        forkParentConversationId: z.string().optional(),
      }),
    )
    .optional(),
});

export const SearchConversationsResponse = z.object({
  results: z
    .array(
      z.object({
        cascadeId: z.string(),
        title: z.string().optional(),
        workspaceName: z.string().optional(),
        snippet: z.string().optional(),
        lastModifiedTime: z.string().optional(),
        matchSource: z.string().optional(),
        matchedStepIndex: int64,
        archived: z.boolean().optional(),
      }),
    )
    .optional(),
});

const BreakdownNode = z.object({ name: z.string().optional(), numTokens: int64 });

export const GeneratorMetadataResponse = z.object({
  generatorMetadata: z
    .array(
      z
        .object({
          stepIndices: z.array(z.number()).optional(),
          chatModel: z
            .object({
              usage: z
                .object({
                  model: z.string().optional(),
                  inputTokens: int64,
                  outputTokens: int64,
                  thinkingOutputTokens: int64,
                  responseOutputTokens: int64,
                  cacheReadTokens: int64,
                  apiProvider: z.string().optional(),
                })
                .optional(),
              chatStartMetadata: z
                .object({
                  checkpointIndex: z.number().optional(),
                  contextWindowMetadata: z
                    .object({
                      estimatedTokensUsed: int64,
                      maxContextTokens: int64,
                      tokenBreakdown: z
                        .object({
                          groups: z
                            .array(
                              BreakdownNode.extend({
                                type: z.string().optional(),
                                children: z.array(BreakdownNode).optional(),
                              }),
                            )
                            .optional(),
                        })
                        .optional(),
                    })
                    .optional(),
                })
                .optional(),
              timeToFirstToken: duration,
              streamingDuration: duration,
              retryInfos: z.array(z.unknown()).optional(),
              responseModel: z.string().optional(),
              modelDisplayName: z.string().optional(),
            })
            .optional(),
        })
        .loose(),
    )
    .optional(),
});
export type GeneratorMetadata = z.infer<typeof GeneratorMetadataResponse>;

export const SidecarsResponse = z.object({
  sidecars: z
    .array(
      z.object({
        sidecarId: z.string(),
        status: z.string().optional(),
        startTimeMs: int64,
        isBundled: z.boolean().optional(),
        config: z.object({ displayName: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

export const EmptyResponse = z.object({}).loose();

/**
 * Conversation steps. Payloads are large (file contents, command output) and
 * vary per step type, so only the envelope is validated here; the agent
 * tracker reads the few fields it needs defensively and drops the rest.
 */
export const StepsResponse = z.object({
  steps: z.array(z.object({ type: z.string().optional(), status: z.string().optional() }).loose()).optional(),
});
export type RawStep = { type?: string; status?: string } & Record<string, unknown>;

export const McpServerStatesResponse = z.object({
  isLoading: z.boolean().optional(),
  states: z
    .array(
      z.object({
        spec: z.object({ serverName: z.string().optional(), name: z.string().optional() }).loose().optional(),
        serverInfo: z.object({ name: z.string().optional(), version: z.string().optional() }).loose().optional(),
        status: z.string().optional(),
        error: z.string().optional(),
        tools: z.array(z.unknown()).optional(),
        toolErrors: z.array(z.unknown()).optional(),
      }),
    )
    .optional(),
});

/** GetAllPlugins: only what ZeroG reads (its own plugin's rules). */
export const PluginsResponse = z.object({
  plugins: z
    .array(
      z
        .object({
          name: z.string().optional(),
          path: z.string().optional(),
          rules: z
            .array(
              z
                .object({
                  memoryId: z.string().optional(),
                  title: z.string().optional(),
                  scope: z.object({ projectScope: z.object({ absoluteFilePath: z.string().optional(), trigger: z.string().optional() }).loose().optional() }).loose().optional(),
                })
                .loose(),
            )
            .optional(),
        })
        .loose(),
    )
    .optional(),
});

export const BackgroundTasksResponse = z.object({
  tasks: z.array(z.object({ step: z.object({}).loose().optional(), taskSnapshot: z.object({}).loose().optional() }).loose()).optional(),
});


export const ForkConversationResponse = z.object({
  newCascadeId: z.string(),
  newWorkspaceUri: z.string().optional(),
  newWorkspaceName: z.string().optional(),
  forkedAtStepIndex: int64,
  warnings: z.array(z.string()).optional(),
});

export const MarkdownResponse = z.object({ markdown: z.string().optional() });
