/**
 * Contract between the ZeroG sidecar server and the UI.
 * Plain types only: the server validates host data with zod before it ever
 * reaches these shapes, so the UI can trust them.
 *
 * One module per area in ./api/; code imports from here.
 */
export * from './api/host.js';
export * from './api/accounts.js';
export * from './api/usage.js';
export * from './api/context.js';
export * from './api/settings.js';
export * from './api/ai.js';
export * from './api/remote.js';
export * from './api/window.js';
export * from './api/proxy.js';
export * from './api/money.js';
export * from './api/fonts.js';
export * from './api/usage-share.js';
export * from './api/diagnostics.js';
export * from './api/agents.js';
export * from './api/native.js';
export * from './api/workspace.js';
export * from './api/projects.js';
export * from './api/quota.js';
export * from './api/sessions.js';
export * from './api/prompts.js';
export * from './api/instances.js';
export * from './api/ssh-sync.js';
// The running effects' settings, as shared/comet names them.
export type { EffectLevel, EffectPalette } from './comet.js';
