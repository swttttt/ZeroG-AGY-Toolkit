import { EventEmitter } from 'node:events';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agyEnv } from '../src/server/agy-quota';
import { readDesktopQuota, runtimePath } from '../src/server/desktop-quota';
import { accountHash } from '../src/server/store/quota-history';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', async (load) => ({ ...await load<typeof import('node:child_process')>(), spawn }));

const home = resolve('private home');
const email = 'alice@example.com';
const opts = { id: accountHash(email)!, home, env: agyEnv({ ANTIGRAVITY_LS_ADDRESS: 'localhost:1', ANTIGRAVITY_CSRF_TOKEN: 'desktop', NO_PROXY: '*' }, home, 'socks5://localhost:1234') };
const port = 'server.go:1591] Language server listening on random port at 3333 for HTTPS (gRPC)\nserver.go:1591] Language server listening on random port at 4444 for HTTP\n';
const profile = 'composite_token_storage.go:232] Using file-based token storage because the caller requested it\n';
const summary = { response: { groups: [{ displayName: 'Gemini', buckets: [{ bucketId: 'short', window: '5h' }, { bucketId: 'long', window: 'weekly', remainingFraction: 0.5 }, { bucketId: 'off', disabled: true }] }] } };
const read = (timeout = 3000) => readDesktopQuota('test-language-server', '2.41.1', opts, timeout);

function fixture(log = port + profile, answers: unknown[] = []) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  child.stdin.on('finish', () => child.emit('close', 0));
  spawn.mockImplementationOnce(() => {
    child.stderr.write(log);
    return child;
  });
  const rpc = vi.fn(async () => Response.json(answers.shift() ?? { userStatus: { email } }));
  vi.stubGlobal('fetch', rpc);
  return { child, rpc };
}

afterEach(() => {
  vi.unstubAllGlobals();
  spawn.mockReset();
});

describe('private desktop quota service', () => {
  it('only resolves bundled server locations, including macOS app bundles', () => {
    expect(runtimePath('relative/Antigravity', 'linux')).toBeNull();
    expect(runtimePath(join(home, 'Antigravity.exe'), 'win32')).toBe(join(home, 'resources', 'bin', 'language_server.exe'));
    expect(runtimePath(join(home, 'antigravity'), 'linux')).toBe(join(home, 'resources', 'bin', 'language_server'));
    expect(runtimePath(join(home, 'Antigravity.app'), 'darwin')).toBe(join(home, 'Antigravity.app', 'Contents', 'Resources', 'bin', 'language_server'));
  });

  it('requires file storage, checks identity around a fresh reading and shuts down', async () => {
    const { child, rpc } = fixture(undefined, [{ userStatus: { email } }, summary]);
    const groups = await read();
    expect(groups).toMatchObject([{ name: 'Gemini', buckets: [{ id: 'short', remainingFraction: 0 }, { id: 'long', remainingFraction: 0.5 }] }]);
    const [, args, config] = spawn.mock.calls[0]!;
    expect(config.cwd).toBe(home);
    expect(config.env.ANTIGRAVITY_LS_ADDRESS).toBeUndefined();
    expect(config.env.ANTIGRAVITY_CSRF_TOKEN).toBeUndefined();
    expect(config.env.NO_PROXY).toBeUndefined();
    expect(config.env.HTTPS_PROXY).toBe('socks5://localhost:1234');
    expect(args).toContain('--headless');
    expect(args).toContain('--exit_on_stdin_close');
    expect(args).toContain('--gemini_dir=' + join(home, '.gemini'));
    const csrf = args.find((s: string) => s.startsWith('--csrf_token=')).split('=')[1];
    expect(csrf).toMatch(/^[a-f0-9]{64}$/);
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc).toHaveBeenNthCalledWith(2, expect.stringMatching(/^http:\/\/127\.0\.0\.1:4444\/.*\/RetrieveUserQuotaSummary$/), expect.objectContaining({
      redirect: 'error', body: '{"forceRefresh":true}', headers: expect.objectContaining({ 'x-codeium-csrf-token': csrf }),
    }));
    expect(child.stdin.writableEnded).toBe(true);
  });

  it.each([false, true])('never accepts another account (changed during the call: %s)', async (late) => {
    const { rpc } = fixture(undefined, [...(late ? [{ userStatus: { email } }, summary] : []), { userStatus: { email: 'wrong@example.com' } }]);
    await expect(read()).rejects.toMatchObject({ code: 'identity-mismatch' });
    expect(rpc).toHaveBeenCalledTimes(late ? 3 : 1);
  });

  it('does not send any requests without explicit file storage proof', async () => {
    const { child, rpc } = fixture(port + 'Using keyring token storage');
    await expect(read(100)).rejects.toMatchObject({ code: 'timeout' });
    expect(rpc).not.toHaveBeenCalled();
    expect(child.stdin.writableEnded).toBe(true);
  });

  it('rejects a response with no usable buckets', async () => {
    fixture(undefined, [{ userStatus: { email } }, { response: { groups: [] } }]);
    await expect(read()).rejects.toMatchObject({ code: 'bad-response' });
  });

  it('discards malformed percentages instead of marking a saved account as full', async () => {
    fixture(undefined, [{ userStatus: { email } }, { response: { groups: [{ displayName: 'Gemini', buckets: [{ bucketId: 'a', remainingFraction: 42 }] }] } }]);
    await expect(read()).rejects.toMatchObject({ code: 'bad-response' });
  });

  it('immediately refuses keyring storage even if file storage was also mentioned', async () => {
    const { rpc } = fixture(port + profile + 'composite_token_storage.go:33] Using keyring token storage');
    await expect(read()).rejects.toMatchObject({ code: 'identity-mismatch' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does not wait for interactive login on revoked credentials', async () => {
    const { rpc } = fixture(profile + 'invalid_grant\nHeadless auth: no valid auth');
    await expect(read()).rejects.toMatchObject({ code: 'invalid-grant' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
