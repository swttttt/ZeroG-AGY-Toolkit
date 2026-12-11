/*
 * What the Workbench keeps while the user looks at other pages. App renders `<main key={route.page}>`,
 * so the page remounts on every visit: in component state a conversation, or a half-written CLI
 * prompt, would be gone each time. These stores live at module level, as long as the panel does.
 *
 * In memory only, on purpose: never localStorage or sessionStorage. A chat or a CLI prompt can hold
 * private text (source code, logs, a key pasted by mistake) that must not be written to disk or
 * outlive the panel.
 */
import { useSyncExternalStore } from 'react';
import type { AiChatMessage, AiChatResponse, BuiltinCliTarget, CliModelsResult, DiscoveredModel, ProviderModelsResult } from '../../../src/shared/api';
import { postJson, request } from '../lib/api';
import { errorText } from './workbench-shared';

export interface Store<T> {
  get: () => T;
  set: (patch: Partial<T> | ((state: T) => Partial<T>)) => void;
  subscribe: (listener: () => void) => () => void;
}

function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** A part of a store's state; `select` must return a part of it (or a primitive), never a new object. */
export function useStore<T, S>(store: Store<T>, select: (state: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

// ── The chat (and the target picked in the bar) ─────────────────────────

export interface ChatTurn extends AiChatMessage {
  id: string;
  model?: string;
  providerName?: string;
  latencyMs?: number;
  usage?: { input?: number; output?: number };
}

export interface ChatState {
  /** The target picked in the bar (a chat model or a CLI agent, see parseSelection); '' until the user picks one. */
  target: string;
  turns: readonly ChatTurn[];
  draft: string;
  system: string;
  showSystem: boolean;
  /** A reply is on its way: true exactly while `inflight` below is set. */
  busy: boolean;
  /** The model picked per provider; missing means the provider's own model. */
  modelChoice: Readonly<Record<string, string>>;
  /** Each provider's model list as last fetched. */
  models: Readonly<Record<string, readonly DiscoveredModel[]>>;
  /** Providers whose model list is being fetched. */
  loadingModels: readonly string[];
}

export const chatStore = createStore<ChatState>({
  target: '',
  turns: [],
  draft: '',
  system: '',
  showSystem: false,
  busy: false,
  modelChoice: {},
  models: {},
  loadingModels: [],
});

/** The /api/ai/chat request in flight. */
let inflight: AbortController | null = null;
let turnSeq = 0;

export interface ChatTarget {
  providerId: string;
  /** Only when it is not the provider's own model. */
  model?: string;
}

/**
 * Sends the draft and appends the reply. A message sent while a reply is still on its way aborts
 * that request: the earlier message stays in the history and goes along as context. An aborted
 * request adds nothing and reports nothing; a failed one puts the message back in the composer and
 * calls onError.
 */
export async function sendChat(target: ChatTarget, onError: (message: string) => void): Promise<void> {
  const prompt = chatStore.get().draft.trim();
  if (!prompt) return;
  inflight?.abort();
  const controller = new AbortController();
  inflight = controller;
  const userTurn: ChatTurn = { id: `u-${++turnSeq}`, role: 'user', content: prompt };
  const turns = [...chatStore.get().turns, userTurn];
  const system = chatStore.get().system.trim();
  chatStore.set({ turns, draft: '', busy: true });
  try {
    const res = await request<AiChatResponse>('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: target.providerId,
        ...(target.model ? { model: target.model } : {}),
        ...(system ? { system } : {}),
        messages: turns.map(({ role, content }) => ({ role, content })),
      }),
      signal: controller.signal,
    });
    // A bridge that ignores the signal still answers: the reply is dropped all the same.
    if (controller.signal.aborted) return;
    const reply: ChatTurn = {
      id: `a-${++turnSeq}`,
      role: 'assistant',
      content: res.text,
      model: res.model,
      providerName: res.providerName,
      latencyMs: res.latencyMs,
      usage: res.usage,
    };
    chatStore.set((s) => ({ turns: [...s.turns, reply] }));
  } catch (error) {
    if (controller.signal.aborted) return;
    onError(errorText(error));
    chatStore.set((s) => ({ turns: s.turns.filter((m) => m.id !== userTurn.id), draft: prompt }));
  } finally {
    // A request that was superseded or aborted leaves `busy` to the one that replaced it (or to abortChat).
    if (inflight === controller) {
      inflight = null;
      chatStore.set({ busy: false });
    }
  }
}

/**
 * Drops the reply in flight, if any. The user's message stays in the history and the chat is no
 * longer busy, so nothing waits for a reply that will never come.
 */
function abortChat(): void {
  const controller = inflight;
  if (!controller) return;
  inflight = null;
  controller.abort();
  chatStore.set({ busy: false });
}

/** Providers whose model list was fetched during this visit to the page. */
const fetchedThisVisit = new Set<string>();

/** The Workbench page is going away: the reply in flight is dropped, model lists are fetched afresh next visit. */
export function leaveWorkbench(): void {
  fetchedThisVisit.clear();
  abortChat();
}

/** A provider's model list, fetched once a visit (its list from an earlier visit shows meanwhile). */
export function loadProviderModelsOnce(providerId: string): void {
  if (fetchedThisVisit.has(providerId)) return;
  fetchedThisVisit.add(providerId);
  void loadProviderModels(providerId);
}

/** Fetches a provider's model list (once at a time); `report` hears about an empty or failed fetch. */
export async function loadProviderModels(providerId: string, report?: (message: string, kind: 'warn' | 'bad') => void): Promise<void> {
  if (chatStore.get().loadingModels.includes(providerId)) return;
  chatStore.set((s) => ({ loadingModels: [...s.loadingModels, providerId] }));
  try {
    const res = await postJson<ProviderModelsResult>('/api/ai/providers/models', { providerId });
    if (res.models.length > 0) chatStore.set((s) => ({ models: { ...s.models, [providerId]: res.models } }));
    else if (res.error) report?.(res.error, 'warn');
  } catch (error) {
    report?.(errorText(error), 'bad');
  } finally {
    chatStore.set((s) => ({ loadingModels: s.loadingModels.filter((id) => id !== providerId) }));
  }
}

// ── The CLI form ────────────────────────────────────────────────────────

export interface CliFormState {
  prompt: string;
  /** The working folder typed or picked; null until then, while the form offers the first recent workspace. */
  cwd: string | null;
  /** The model picked per CLI ('' = the CLI's own default); missing means the discovered default. */
  modelChoice: Partial<Record<BuiltinCliTarget, string>>;
  /** The model typed per CLI when "Custom model…" is picked. */
  customModel: Partial<Record<BuiltinCliTarget, string>>;
  /** Catalogs refreshed by hand (POST /api/ai/cli-models), shown instead of what GET /api/ai/cli-models had. */
  catalogs: Partial<Record<BuiltinCliTarget, CliModelsResult>>;
}

export const cliStore = createStore<CliFormState>({ prompt: '', cwd: null, modelChoice: {}, customModel: {}, catalogs: {} });
