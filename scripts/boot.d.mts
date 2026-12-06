import type { ChildProcess } from 'node:child_process';

export function freePort(): Promise<number>;

export interface BootedSidecar {
  base: string;
  token: string;
  port: number;
  dataDir: string;
  appData: string;
  child: ChildProcess;
  startupMs: number;
  output(): string;
  stop(): Promise<void>;
}

export function bootSidecar(sidecarDir: string, options?: { timeoutMs?: number; entry?: string; env?: Record<string, string> }): Promise<BootedSidecar>;
