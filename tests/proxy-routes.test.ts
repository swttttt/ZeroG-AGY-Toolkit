import { describe, expect, it, vi } from 'vitest';
import type { Handler, HttpError, Reply } from '../src/server/http';
import type { ProxyManager } from '../src/server/proxy';
import { registerProxyRoutes } from '../src/server/proxy-routes';

function setup() {
  const proxy = {
    status: vi.fn(async () => ({ enabled: true, url: 'http://127.0.0.1:7890', applied: true })),
    detect: vi.fn(async () => [{ url: 'http://127.0.0.1:7890', source: 'clash' }]),
    test: vi.fn(async (url?: string, forceHttp1?: boolean) => ({ ok: true, url: url ?? 'saved', forceHttp1: forceHttp1 ?? false, ms: 42 })),
  };
  const routes = new Map<string, Handler>();
  registerProxyRoutes(routes, proxy as unknown as ProxyManager);
  const call = async (key: string, body?: unknown) => (await routes.get(key)!({ url: new URL(`http://127.0.0.1${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body })) as Extract<Reply, { kind: 'json' }>;
  return { proxy, call };
}

describe('proxy routes', () => {
  it('give the proxy in use and the ones found on this computer', async () => {
    const { call, proxy } = setup();
    expect((await call('GET /api/proxy')).data).toEqual({ enabled: true, url: 'http://127.0.0.1:7890', applied: true });
    expect((await call('POST /api/proxy/detect')).data).toEqual({ detected: [{ url: 'http://127.0.0.1:7890', source: 'clash' }] });
    expect(proxy.detect).toHaveBeenCalledTimes(1);
  });

  it('test a proxy as given, or the saved one without a body', async () => {
    const { call, proxy } = setup();
    expect((await call('POST /api/proxy/test', { url: 'socks5://127.0.0.1:1080', forceHttp1: true })).data).toMatchObject({ ok: true, url: 'socks5://127.0.0.1:1080', forceHttp1: true });
    expect(proxy.test).toHaveBeenLastCalledWith('socks5://127.0.0.1:1080', true);
    await call('POST /api/proxy/test');
    expect(proxy.test).toHaveBeenLastCalledWith(undefined, undefined);
    await call('POST /api/proxy/test', {});
    expect(proxy.test).toHaveBeenCalledTimes(3);
  });

  it('answer 400 for a body that does not fit, without testing anything', async () => {
    const { call, proxy } = setup();
    for (const body of [{ url: 42 }, { forceHttp1: 'yes' }, 'socks5://x', [1]]) {
      await expect(call('POST /api/proxy/test', body)).rejects.toMatchObject({ status: 400, code: 'bad_param' } satisfies Partial<HttpError>);
    }
    await expect(call('POST /api/proxy/test', { url: 42 })).rejects.toThrow(/url: expected string, received number/);
    expect(proxy.test).not.toHaveBeenCalled();
  });
});
