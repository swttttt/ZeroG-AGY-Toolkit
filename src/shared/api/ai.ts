// Optional AI helpers: providers, external CLIs and subagents, delegation.

export type AiProtocol = 'openai' | 'openai-responses' | 'anthropic' | 'gemini';

export interface AiProviderConfig {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
}

export interface AiProviderSummary {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  enabled: boolean;
  hasKey: boolean;
  maskedKey: string;
}

export interface CustomCliAgentConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  enabled: boolean;
}

export interface CustomCliAgentSummary extends CustomCliAgentConfig {
  available: boolean;
  resolvedPath?: string;
}

export interface AiSettings {
  defaultProviderId: string;
  translateThinking: boolean;
  translateTitles: boolean;
  tabComplete: boolean;
  promptEnhance: boolean;
  providers: AiProviderConfig[];
  /** Opt-in: lets Antigravity delegate tasks to configured custom models & local CLI agents via ZeroG MCP. */
  allowMcpDelegation?: boolean;
  /** Opt-in: lets external MCP clients (Claude Code, Codex, scripts) delegate tasks to local `agy` CLI via ZeroG. */
  allowExternalToAgy?: boolean;
  /** User-defined local CLI agent profiles (prompts always go on stdin, never through a shell). */
  customClis?: CustomCliAgentConfig[];
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  defaultProviderId: '',
  translateThinking: false,
  translateTitles: false,
  tabComplete: false,
  promptEnhance: false,
  providers: [],
  allowMcpDelegation: false,
  allowExternalToAgy: false,
  customClis: [],
};

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChatResponse {
  text: string;
  model: string;
  providerId: string;
  providerName: string;
  latencyMs: number;
  usage?: { input?: number; output?: number };
}

export interface AiTestResult {
  ok: boolean;
  latencyMs?: number;
  model?: string;
  reply?: string;
  error?: string;
  checkedAt: string;
}

export interface ExternalCliInfo {
  available: boolean;
  path?: string;
}

export interface DiscoveredModel {
  id: string;
  label: string;
  isDefault?: boolean;
  hidden?: boolean;
  source: 'live' | 'cache' | 'config' | 'builtin';
}

export interface CliModelsResult {
  target: BuiltinCliTarget;
  available: boolean;
  defaultModel?: string;
  configuredModel?: string;
  models: DiscoveredModel[];
  source: 'live' | 'cache' | 'config' | 'builtin' | 'none';
  fetchedAt: string;
  error?: string;
}

export interface ProviderModelsResult {
  models: DiscoveredModel[];
  fetchedAt: string;
  error?: string;
}

export type BuiltinCliTarget = 'codex' | 'claude' | 'gemini' | 'agy';

export type ExternalSubagentTarget = BuiltinCliTarget | 'custom' | 'provider';

export interface ExternalCliDetectionMap {
  codex: ExternalCliInfo;
  claude: ExternalCliInfo;
  gemini: ExternalCliInfo;
  agy: ExternalCliInfo;
}

export interface ExternalSubagentRun {
  id: string;
  target: ExternalSubagentTarget;
  providerId?: string;
  providerName?: string;
  cliId?: string;
  cliName?: string;
  model?: string;
  prompt: string;
  cwd?: string;
  source?: 'ui' | 'mcp';
  depth?: number;
  status: 'running' | 'done' | 'error' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  usage?: { input?: number; output?: number };
  output: string;
  error?: string;
}

export interface DelegationMcpConfigSnippet {
  mcpServers: {
    'zerog-delegation': {
      command: string;
      args: string[];
      env?: Record<string, string>;
    };
  };
}

export interface AiStatusResponse {
  defaultProviderId: string;
  translateThinking: boolean;
  translateTitles: boolean;
  tabComplete: boolean;
  promptEnhance: boolean;
  allowMcpDelegation: boolean;
  allowExternalToAgy: boolean;
  providers: AiProviderSummary[];
  customClis: CustomCliAgentSummary[];
  clis: { codex: ExternalCliInfo; claude: ExternalCliInfo; gemini?: ExternalCliInfo; agy?: ExternalCliInfo };
  allClis: ExternalCliDetectionMap;
  recentRuns: ExternalSubagentRun[];
  delegationMcpConfig?: DelegationMcpConfigSnippet;
}

export interface DelegationTargetsResponse {
  allowMcpDelegation: boolean;
  allowExternalToAgy: boolean;
  defaultProviderId: string;
  providers: AiProviderSummary[];
  clis: ExternalCliDetectionMap;
  cliModels?: Partial<Record<BuiltinCliTarget, CliModelsResult>>;
  customClis: CustomCliAgentSummary[];
  activeRuns: ExternalSubagentRun[];
}
