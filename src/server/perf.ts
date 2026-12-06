import type { PerfSample, ServerPerf } from '../shared/api.js';

const SAMPLE_MS = 60_000;
const KEEP = 60;
const MB = 1024 * 1024;

/**
 * Measured, not estimated: CPU time and memory of this sidecar process, one
 * sample a minute for the last hour, so the diagnostics page can show whether
 * memory keeps growing over a long session. CPU % is of one core.
 */
export class ProcessMeter {
  private readonly samples: PerfSample[] = [];
  private last = { cpu: process.cpuUsage(), at: performance.now() };
  private readonly started = { cpu: process.cpuUsage(), at: performance.now() };
  private timer: NodeJS.Timeout | null = null;

  start(): this {
    if (!this.timer) {
      this.timer = setInterval(() => this.sample(), SAMPLE_MS);
      this.timer.unref?.();
    }
    return this;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Takes a sample now (also what the timer does). */
  sample(at = new Date()): PerfSample {
    const cpu = process.cpuUsage();
    const now = performance.now();
    const s: PerfSample = { at: at.toISOString(), cpuPct: pct(cpu, this.last.cpu, now - this.last.at), ...memory() };
    this.last = { cpu, at: now };
    this.samples.push(s);
    if (this.samples.length > KEEP) this.samples.shift();
    return s;
  }

  report(): ServerPerf {
    const cpu = process.cpuUsage();
    const now = performance.now();
    return {
      uptimeSec: Math.round(process.uptime()),
      // Since the last sample, so a reading right after one is noisy but honest.
      cpuPct: pct(cpu, this.last.cpu, now - this.last.at),
      cpuPctAvg: pct(cpu, this.started.cpu, now - this.started.at),
      cpuMs: Math.round((cpu.user + cpu.system) / 1000),
      ...memory(),
      samples: this.samples.map((s) => ({ ...s })),
      sampleEverySec: SAMPLE_MS / 1000,
    };
  }
}

function pct(now: NodeJS.CpuUsage, before: NodeJS.CpuUsage, wallMs: number): number {
  if (wallMs <= 0) return 0;
  const usedMs = (now.user - before.user + (now.system - before.system)) / 1000;
  return Math.round((usedMs / wallMs) * 1000) / 10;
}

function memory(): { rssMb: number; heapMb: number } {
  const m = process.memoryUsage();
  return { rssMb: Math.round((m.rss / MB) * 10) / 10, heapMb: Math.round((m.heapUsed / MB) * 10) / 10 };
}
