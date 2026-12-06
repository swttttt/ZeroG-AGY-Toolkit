/**
 * Minimal Chrome DevTools Protocol client over the runtime's built-in
 * WebSocket (Node ≥ 22). One instance per page target.
 */
export class CdpError extends Error {
  constructor(
    message: string,
    readonly code: 'timeout' | 'closed' | 'protocol' | 'connect',
  ) {
    super(message);
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class CdpSession {
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();
  private readonly closeListeners = new Set<() => void>();
  private open = true;

  private constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', (event) => this.onMessage(event.data));
    ws.addEventListener('close', () => this.handleClose());
    ws.addEventListener('error', () => this.handleClose());
  }

  static connect(url: string, timeoutMs = 3000): Promise<CdpSession> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (error) {
        reject(new CdpError((error as Error).message, 'connect'));
        return;
      }
      const timer = setTimeout(() => {
        ws.close();
        reject(new CdpError('connect timed out', 'timeout'));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CdpSession(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new CdpError('connection refused', 'connect'));
      });
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 5000): Promise<T> {
    if (!this.open) return Promise.reject(new CdpError('session closed', 'closed'));
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new CdpError(`${method} timed out`, 'timeout'));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Evaluates an expression in the page; page exceptions become rejections. */
  async evaluate<T = unknown>(expression: string, timeoutMs = 5000): Promise<T> {
    const res = await this.send<{ result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } }>(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
    );
    if (res.exceptionDetails) {
      const detail = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'exception';
      throw new CdpError(detail.split('\n')[0]!.slice(0, 300), 'protocol');
    }
    return res.result?.value as T;
  }

  on(event: string, fn: (params: unknown) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  onClose(fn: () => void): void {
    if (this.open) this.closeListeners.add(fn);
    else fn();
  }

  private handleClose(): void {
    if (!this.open) return;
    this.open = false;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new CdpError('session closed', 'closed'));
    }
    this.pending.clear();
    for (const listener of this.closeListeners) listener();
    this.closeListeners.clear();
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
    this.handleClose();
  }

  private onMessage(data: unknown): void {
    let msg: { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };
    try {
      msg = JSON.parse(typeof data === 'string' ? data : String(data));
    } catch {
      return;
    }
    if (typeof msg.id === 'number') {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new CdpError(msg.error.message ?? 'protocol error', 'protocol'));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
  }
}
