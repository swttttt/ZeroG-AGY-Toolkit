import type { z } from 'zod';
import { hostRpcUrl, type HostRpcMethod } from './contract.js';
import type { LsEndpoint } from './discovery.js';

export type RpcErrorCode = 'unreachable' | 'timeout' | 'http' | 'unimplemented' | 'schema';

export class RpcError extends Error {
  constructor(
    readonly code: RpcErrorCode,
    readonly method: string,
    message: string,
    readonly status?: number,
  ) {
    super(`${method}: ${message}`);
    this.name = 'RpcError';
  }
}

export interface RpcMethodHealth {
  method: string;
  calls: number;
  fails: number;
  lastCode: RpcErrorCode | null;
  lastError: string | null;
  lastAt: string;
  lastOkAt: string | null;
}

/**
 * Outcome of every language-server call this process made, per method. A
 * method that starts answering "unimplemented" or with an unexpected shape
 * after an Antigravity update is the API side of the compatibility check.
 */
export class RpcHealth {
  private readonly methods = new Map<string, RpcMethodHealth>();

  record(method: string, error: RpcError | null, at = new Date()): void {
    // Method names come from ZeroG's own code, so the map stays small.
    const m = this.methods.get(method) ?? { method, calls: 0, fails: 0, lastCode: null, lastError: null, lastAt: at.toISOString(), lastOkAt: null };
    m.calls++;
    m.lastAt = at.toISOString();
    if (error) {
      m.fails++;
      m.lastCode = error.code;
      m.lastError = error.message.slice(0, 200);
    } else {
      m.lastCode = null;
      m.lastError = null;
      m.lastOkAt = m.lastAt;
    }
    this.methods.set(method, m);
  }

  list(): RpcMethodHealth[] {
    return [...this.methods.values()].map((m) => ({ ...m })).sort((a, b) => a.method.localeCompare(b.method));
  }
}

export const rpcHealth = new RpcHealth();

export interface CallOptions {
  timeoutMs?: number;
}

/**
 * Minimal Connect-protocol JSON client for the Antigravity language server.
 * Every response goes through a zod schema: an unexpected shape becomes a
 * typed `schema` error instead of undefined values leaking into the UI.
 */
export class LsClient {
  constructor(
    readonly endpoint: LsEndpoint,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly defaultTimeoutMs = 8000,
    private readonly health: RpcHealth = rpcHealth,
  ) {}

  async call<S extends z.ZodType>(method: HostRpcMethod, body: unknown, schema: S, options: CallOptions = {}): Promise<z.infer<S>> {
    try {
      const data = await this.request(method, body, schema, options);
      this.health.record(method, null);
      return data;
    } catch (error) {
      if (error instanceof RpcError) this.health.record(method, error);
      throw error;
    }
  }

  private async request<S extends z.ZodType>(method: HostRpcMethod, body: unknown, schema: S, options: CallOptions): Promise<z.infer<S>> {
    const controller = new AbortController();
    // One limit for the whole exchange, body included: callers share one pending request, so a
    // language server that sends its headers and then stalls must not hold all of them for
    // minutes. The race stops waiting even when a fetch does not stop reading on abort.
    const timedOut = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new RpcError('timeout', method, 'timed out')), { once: true });
    });
    timedOut.catch(() => {});
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? this.defaultTimeoutMs);
    let response: Response;
    let text: string;
    try {
      response = await Promise.race([
        this.fetchImpl(hostRpcUrl(this.endpoint.address, method), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-codeium-csrf-token': this.endpoint.csrfToken,
          },
          body: JSON.stringify(body ?? {}),
          signal: controller.signal,
        }),
        timedOut,
      ]);
      text = await Promise.race([response.text(), timedOut]);
    } catch (error) {
      if (error instanceof RpcError) throw error;
      const aborted = (error as Error).name === 'AbortError' || controller.signal.aborted;
      throw new RpcError(aborted ? 'timeout' : 'unreachable', method, aborted ? 'timed out' : (error as Error).message);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const code: RpcErrorCode = response.status === 501 || response.status === 404 ? 'unimplemented' : 'http';
      throw new RpcError(code, method, `HTTP ${response.status} ${text.slice(0, 160)}`, response.status);
    }
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new RpcError('schema', method, 'response is not JSON');
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new RpcError('schema', method, parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    return parsed.data;
  }

  async healthy(timeoutMs = 2500): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.fetchImpl(`http://${this.endpoint.address}/healthz`, { signal: controller.signal });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
