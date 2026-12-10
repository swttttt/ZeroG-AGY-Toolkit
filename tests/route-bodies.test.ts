import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { registerAiRoutes } from '../src/server/ai-routes';
import { AiHelperService } from '../src/server/ai-client';
import { registerExplorerRoutes } from '../src/server/explorer-routes';
import { ExternalSubagentManager } from '../src/server/external-agent';
import { HttpError, type Handler, type Reply } from '../src/server/http';
import { registerInstanceRoutes } from '../src/server/instance-routes';
import { createLogger } from '../src/server/logger';
import { issueText, parseBody, settingsFile, updateSettings } from '../src/server/route-util';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { registerSshRoutes } from '../src/server/ssh-routes';
import { SettingsFileError, SettingsStore } from '../src/server/store/settings';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `zerog-bodies-${name}-`));

function caller(routes: Map<string, Handler>) {
  return async (key: string, body?: unknown) => (await routes.get(key)!({ url: new URL(`http://127.0.0.1${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body })) as Extract<Reply, { kind: 'json' }>;
}

async function settingsStore() {
  const s = new SettingsStore(tempDir('settings'));
  await s.load();
  return s;
}

describe('request bodies are checked at the door', () => {
  const Schema = z.object({ name: z.string().max(5), on: z.boolean().optional(), tags: z.array(z.string()).optional() });

  it('pass what fits, and a missing body counts as an empty one', () => {
    expect(parseBody(Schema, { name: 'ok', extra: 1 })).toEqual({ name: 'ok' });
    expect(parseBody(z.object({ on: z.boolean().optional() }), undefined)).toEqual({});
    expect(parseBody(z.object({ on: z.boolean().optional() }), null)).toEqual({});
  });

  it('answer 400 with one short line naming each field, and the code the route has always used', () => {
    const fail = (raw: unknown, code?: string) => {
      try {
        parseBody(Schema, raw, code);
      } catch (error) {
        return error as HttpError;
      }
      throw new Error('accepted');
    };
    const e = fail({ name: 'far too long', on: 'yes' });
    expect(e).toBeInstanceOf(HttpError);
    expect(e).toMatchObject({ status: 400, code: 'bad_request' });
    expect(e.message).toBe('name: Too big: expected string to have <=5 characters; on: expected boolean, received string');
    expect(fail([1, 2], 'bad_param')).toMatchObject({ status: 400, code: 'bad_param', message: 'body: expected object, received array' });
    expect(fail({ name: 1, on: 2, tags: [3, 4] }).message).toBe('name: expected string, received number; on: expected boolean, received number; tags.0: expected string, received number (and 1 more)');
  });

  it('report a refused settings change as 400 invalid_settings, and a file that is not settings as 400 not_settings', async () => {
    const s = await settingsStore();
    await expect(updateSettings(s, { currency: 'NOPE' })).rejects.toMatchObject({ status: 400, code: 'invalid_settings' });
    await expect(updateSettings(s, { currency: 'EUR' })).resolves.toMatchObject({ currency: 'EUR' });
    await expect(settingsFile(async () => Promise.reject(new SettingsFileError('not a ZeroG settings file')))).rejects.toMatchObject({ status: 400, code: 'not_settings' });
    await expect(settingsFile(async () => Promise.reject(new Error('disk full')))).rejects.not.toBeInstanceOf(HttpError);
    const issues = new z.ZodError([{ code: 'custom', path: [], message: 'Invalid input: bad' }]);
    expect(issueText(issues)).toBe('body: bad');
  });
});

describe('settings changes the settings refuse are the caller’s mistake, not a server error', () => {
  it('in the settings route', async () => {
    const s = await settingsStore();
    const call = caller(createRoutes({ adapter: { mode: 'sidecar' }, settings: s, log: quiet, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '9.9.9', startedAt: new Date().toISOString() } as unknown as RouteDeps));
    await expect(call('POST /api/settings', ['currency'])).rejects.toMatchObject({ status: 400, code: 'invalid_settings' });
    await expect(call('POST /api/settings', { currency: 7 })).rejects.toMatchObject({ status: 400, code: 'invalid_settings' });
    await expect(call('POST /api/settings/restore', {})).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/settings/import', { apply: 'yes' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    // A preview without a file is still a preview of nothing usable: the file is the one that is wrong.
    await expect(call('POST /api/settings/import', {})).rejects.toMatchObject({ status: 400, code: 'not_settings' });
    expect((await call('POST /api/settings/reset')).data).toMatchObject({ skipped: [] });
  });

  it('in the AI settings routes, which answered 500 before', async () => {
    const s = await settingsStore();
    const routes = new Map<string, Handler>();
    registerAiRoutes(routes, { settings: s, ai: new AiHelperService(), subagents: new ExternalSubagentManager({ log: quiet }) });
    const call = caller(routes);
    await expect(call('POST /api/ai/providers/save', { name: 'x'.repeat(200), protocol: 'openai', model: 'gpt-4o-mini' })).rejects.toMatchObject({ status: 400, code: 'invalid_settings' });
    await expect(call('POST /api/ai/clis/save', { name: 'n'.repeat(200), command: 'codex' })).rejects.toMatchObject({ status: 400, code: 'invalid_settings' });
    // Wrong types are refused instead of quietly ignored.
    await expect(call('POST /api/ai/features', { tabComplete: 'yes' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/ai/clis/save', { name: 'Codex', command: 'codex', args: '--yolo' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/ai/chat', { prompt: ['hi'] })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    expect(s.get().ai.tabComplete).toBe(false);
    // What the panel, the window and the MCP tools send is taken as before.
    await call('POST /api/ai/features', { tabComplete: true });
    expect(s.get().ai.tabComplete).toBe(true);
    const saved = (await call('POST /api/ai/providers/save', { name: 'Local', protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen', enabled: true })).data as { id: string };
    await call('POST /api/ai/features', { defaultProviderId: saved.id, translateTitles: true });
    expect(s.get().ai).toMatchObject({ defaultProviderId: saved.id, translateTitles: true, tabComplete: true });
    await expect(call('POST /api/ai/subagents/start', { source: 'mcp', depth: 1, target: 'provider', prompt: 'x', waitMs: 0 })).rejects.toMatchObject({ code: 'delegation_off' });
    await expect(call('POST /api/ai/subagents/run', { target: 'codex', prompt: 'x', cwd: undefined, providerId: undefined })).rejects.toMatchObject({ code: 'confirm_required' });
    expect((await call('POST /api/ai/providers/delete', { id: saved.id })).data).toMatchObject({ ok: true });
  });
});

describe('the other route areas check their bodies with their own codes', () => {
  it('SSH: a body that does not fit is bad_param, a bad host bad_host, a missing confirmation confirm_required', async () => {
    const routes = new Map<string, Handler>();
    const sync = { hosts: async () => [], log: () => [], sync: async () => ({}), restore: async () => ({}), stopServer: async () => ({}) };
    registerSshRoutes(routes, { sync: sync as never, payloadFor: async () => 'token', currentAccountId: () => 'abcdef012345' });
    const call = caller(routes);
    await expect(call('POST /api/ssh/sync', { host: 'dev-box', account: 7, confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/ssh/sync', { host: 'dev-box', account: 'nope', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param', message: 'account: must be an account id' });
    await expect(call('POST /api/ssh/sync', { host: '../x', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    await expect(call('POST /api/ssh/restore', { confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    await expect(call('POST /api/ssh/stop-server', { host: 7, confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    await expect(call('POST /api/ssh/restore', { host: 'dev-box' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/ssh/stop-server', [])).rejects.toMatchObject({ status: 400, code: 'bad_param' });
  });

  it('SSH: a host’s copy read again or forgotten tells the usage views to read again', async () => {
    const routes = new Map<string, Handler>();
    let changed = 0;
    const remote = { pullHost: async (host: string) => ({ ok: true, host, sessions: 1, records: 2 }), removeCache: async () => true, available: () => true, listCached: async () => [] };
    const sync = { hosts: async () => [], log: () => [], sync: async () => ({}), restore: async () => ({}), stopServer: async () => ({}) };
    registerSshRoutes(routes, { sync: sync as never, remote: remote as never, onRemoteChange: () => void changed++ });
    const call = caller(routes);
    await call('POST /api/ssh/remote/pull', { host: 'dev-box' });
    expect(changed).toBe(1);
    await call('POST /api/ssh/remote/remove', { host: 'dev-box' });
    expect(changed).toBe(2);
    await expect(call('POST /api/ssh/remote/pull', { host: '../x' })).rejects.toMatchObject({ code: 'bad_host' });
    expect(changed).toBe(2);
  });

  it('instances: not an object or not an instance id is bad_param', async () => {
    const routes = new Map<string, Handler>();
    const updated: unknown[] = [];
    const manager = { update: async (id: string, patch: unknown) => (updated.push(patch), { id }), launch: async () => ({ alreadyRunning: false }) };
    registerInstanceRoutes(routes, { manager: manager as never });
    const call = caller(routes);
    await expect(call('POST /api/instances', 'x')).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/instances/launch', { id: 5 })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/instances/launch', { id: 'ABC' })).rejects.toMatchObject({ status: 400, code: 'bad_param', message: 'id must be an instance id' });
    // The instance's own fields go to the manager as they came; it checks each of them.
    await call('POST /api/instances/update', { id: 'abcdef01', name: 'Work', env: { HTTPS_PROXY: 'http://127.0.0.1:7890' } });
    expect(updated).toEqual([{ id: 'abcdef01', name: 'Work', env: { HTTPS_PROXY: 'http://127.0.0.1:7890' } }]);
  });

  it('explorer: lists and flags of the wrong type are bad_param, before any change', async () => {
    const routes = new Map<string, Handler>();
    let saved = 0;
    const meta = { load: async () => {}, save: async () => void saved++, visit: () => {}, groups: () => [], createGroup: () => {}, editTags: () => {}, setGroup: () => {} };
    registerExplorerRoutes(routes, { adapter: { sessions: async () => [], archivedSessions: async () => [] }, telemetry: {}, settings: { get: () => ({ sessionIndex: false }) }, actions: { record: async () => {} }, log: quiet, index: {}, meta, paths: {}, version: 't', sessions: async () => [] } as never);
    const call = caller(routes);
    await expect(call('POST /api/explorer/marks', { ids: 'x' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/explorer/marks', { ids: ['11111111-2222-4333-8444-555555555555'], starred: 'yes' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/explorer/marks', { ids: ['11111111-2222-4333-8444-555555555555'], groupId: 3 })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/explorer/fork', { id: '11111111-2222-4333-8444-555555555555', step: '3', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/explorer/groups', { op: 'create', name: 'Ops', color: 'red' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/explorer/visit', {})).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    expect(saved).toBe(0);
    expect((await call('POST /api/explorer/groups', { op: 'create', name: 'Ops', color: 2 })).data).toEqual({ groups: [] });
    expect(saved).toBe(1);
  });
});
