// Reproducible performance benchmark of the ZeroG sidecar.
//
//   pnpm bench                      boots dist/zerog (run "pnpm build" first) with an empty
//                                   Antigravity profile: startup, request latency, memory
//                                   before/after load, idle CPU. Same steps every run.
//   pnpm bench -- --url http://127.0.0.1:47810 [--token T]
//                                   measures a server that is already running (the dev server
//                                   or the installed sidecar) against the real Antigravity,
//                                   with read-only GET requests only.
//   --requests N   requests per endpoint (default 200; 20 with --url)
//   --idle S       idle window for the CPU reading in seconds (default 20)
//   --soak S       afterwards, S seconds of steady requests (5 per second, all endpoints in turn)
//                  with memory read every 10 s: shows whether memory keeps growing
//   --json FILE    also write the results as JSON
//
// Every figure comes from a measurement in this run: latency from the client's
// clock, CPU time and memory from the server process's own counters
// (/api/diagnostics → perf.server). Nothing is estimated.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootSidecar } from './boot.mjs';
import { pkg, PLUGIN_DIR_NAME, root, SIDECAR_ID } from './lib.mjs';

/** @typedef {import('./boot.mjs').BootedSidecar} BootedSidecar */
/** @typedef {{ rssMb: number, heapMb: number }} Memory */

const argv = process.argv.slice(2);
/**
 * @template T
 * @param {string} name
 * @param {T} fallback
 * @returns {string | T}
 */
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? /** @type {string} */ (argv[i + 1]) : fallback;
};
const external = opt('url', null);
const requests = Number(opt('requests', external ? 20 : 200));
const idleSec = Number(opt('idle', 20));
const jsonOut = opt('json', null);
const soakSec = Number(opt('soak', 0));

const sidecar = external ? null : await bootSidecar(join(root, 'dist', PLUGIN_DIR_NAME, 'sidecars', SIDECAR_ID));
// Without --url the sidecar was started above.
const base = external ?? /** @type {BootedSidecar} */ (sidecar).base;
const headers = { 'X-Sidecar-Token': external ? (opt('token', '') ?? '') : /** @type {BootedSidecar} */ (sidecar).token };
/** @param {string} path */
const get = async (path) => {
  const res = await fetch(`${base}${path}`, { headers });
  const body = await res.arrayBuffer();
  return { status: res.status, bytes: body.byteLength, body };
};
const perf = async () => JSON.parse(Buffer.from((await get('/api/diagnostics')).body).toString('utf8')).perf.server;

/** @param {number[]} ms */
function stats(ms) {
  const v = [...ms].sort((a, b) => a - b);
  /** @param {number} p */
  const q = (p) => /** @type {number} */ (v[Math.min(v.length - 1, Math.floor(p * v.length))]);
  return { n: v.length, p50: round(q(0.5)), p95: round(q(0.95)), max: round(/** @type {number} */ (v.at(-1))) };
}
/** @param {number} n */
const round = (n) => Math.round(n * 100) / 100;

// Endpoints: without Antigravity the host calls fail fast, so these measure ZeroG's own overhead.
const endpoints = external
  ? ['/api/meta', '/api/host', '/api/sessions', '/api/usage?days=30', '/api/quota', '/api/agents', '/api/attention', '/api/diagnostics']
  : ['/', '/api/meta', '/api/settings', '/api/sessions', '/api/diagnostics'];

/**
 * Filled in step by step below; printed only when every step finished.
 * @typedef {object} BenchResult
 * @property {string} tool
 * @property {string} mode
 * @property {string} node
 * @property {string} platform
 * @property {string} at
 * @property {number} [startupMs]
 * @property {Memory} memoryAfterWarmup
 * @property {Record<string, { status: number, n: number, p50: number, p95: number, max: number }>} latency
 * @property {{ requests: number, cpuMs: number, cpuPctOfOneCore: number }} underLoad
 * @property {Memory} memoryAfterLoad
 * @property {{ seconds: number, cpuMs: number, cpuPctOfOneCore: number } & Memory} idle
 * @property {{ seconds: number, requests: number, cpuPctOfOneCore: number, heapMbFirstThird: number, heapMbLastThird: number, rssMbFirstThird: number, rssMbLastThird: number, series: ({ sec: number } & Memory)[] }} [soak]
 */
const result = /** @type {BenchResult} */ ({ tool: `ZeroG-AGY-Toolkit ${pkg.version}`, mode: external ? 'running server' : 'built sidecar, empty profile', node: process.version, platform: `${process.platform}-${process.arch}`, at: new Date().toISOString() });
try {
  if (sidecar) result.startupMs = sidecar.startupMs;
  // Warm-up: first requests compile code paths and fill caches.
  for (const e of endpoints) await get(e);
  const warm = await perf();
  result.memoryAfterWarmup = { rssMb: warm.rssMb, heapMb: warm.heapMb };

  result.latency = {};
  const cpuBefore = (await perf()).cpuMs;
  const t0 = performance.now();
  for (const e of endpoints) {
    const ms = [];
    let status = 0;
    for (let i = 0; i < requests; i++) {
      const s = performance.now();
      status = (await get(e)).status;
      ms.push(performance.now() - s);
    }
    result.latency[e] = { status, ...stats(ms) };
  }
  const busyWall = performance.now() - t0;
  const loaded = await perf();
  result.underLoad = { requests: requests * endpoints.length, cpuMs: loaded.cpuMs - cpuBefore, cpuPctOfOneCore: round(((loaded.cpuMs - cpuBefore) / busyWall) * 100) };
  result.memoryAfterLoad = { rssMb: loaded.rssMb, heapMb: loaded.heapMb };

  // Idle: nothing asks the server anything (its own timers keep running).
  const i0 = await perf();
  const w0 = performance.now();
  await new Promise((r) => setTimeout(r, idleSec * 1000));
  const i1 = await perf();
  result.idle = { seconds: idleSec, cpuMs: i1.cpuMs - i0.cpuMs, cpuPctOfOneCore: round(((i1.cpuMs - i0.cpuMs) / (performance.now() - w0)) * 100), rssMb: i1.rssMb, heapMb: i1.heapMb };

  if (soakSec > 0) {
    /** @type {({ sec: number } & Memory)[]} */
    const series = [];
    const start = performance.now();
    const c0 = (await perf()).cpuMs;
    let sent = 0;
    let nextSample = 0;
    while (performance.now() - start < soakSec * 1000) {
      const elapsed = performance.now() - start;
      if (elapsed >= nextSample) {
        const p = await perf();
        series.push({ sec: Math.round(elapsed / 1000), rssMb: p.rssMb, heapMb: p.heapMb });
        nextSample += 10_000;
      }
      await get(/** @type {string} */ (endpoints[sent++ % endpoints.length]));
      await new Promise((r) => setTimeout(r, 200));
    }
    const last = await perf();
    series.push({ sec: soakSec, rssMb: last.rssMb, heapMb: last.heapMb });
    const third = Math.max(1, Math.floor(series.length / 3));
    /**
     * @param {({ sec: number } & Memory)[]} xs
     * @param {keyof Memory} k
     */
    const avg = (xs, k) => round(xs.reduce((a, x) => a + x[k], 0) / xs.length);
    result.soak = {
      seconds: soakSec,
      requests: sent,
      cpuPctOfOneCore: round(((last.cpuMs - c0) / (performance.now() - start)) * 100),
      // First third vs last third: a leak shows as a steady rise, GC noise does not.
      heapMbFirstThird: avg(series.slice(0, third), 'heapMb'),
      heapMbLastThird: avg(series.slice(-third), 'heapMb'),
      rssMbFirstThird: avg(series.slice(0, third), 'rssMb'),
      rssMbLastThird: avg(series.slice(-third), 'rssMb'),
      series,
    };
  }
} finally {
  await sidecar?.stop();
}

console.log(`\n${result.tool} · ${result.mode} · Node ${result.node} · ${result.platform}`);
if (result.startupMs !== undefined) console.log(`startup            ${result.startupMs} ms`);
console.log(`memory after warm-up  RSS ${result.memoryAfterWarmup.rssMb} MB · heap ${result.memoryAfterWarmup.heapMb} MB`);
console.log(`memory after load     RSS ${result.memoryAfterLoad.rssMb} MB · heap ${result.memoryAfterLoad.heapMb} MB`);
console.log(`load               ${result.underLoad.requests} requests · CPU ${result.underLoad.cpuMs} ms (${result.underLoad.cpuPctOfOneCore}% of one core while busy)`);
console.log(`idle ${result.idle.seconds}s          CPU ${result.idle.cpuMs} ms (${result.idle.cpuPctOfOneCore}% of one core)`);
if (result.soak) {
  const k = result.soak;
  console.log(`soak ${k.seconds}s         ${k.requests} requests · CPU ${k.cpuPctOfOneCore}% · heap ${k.heapMbFirstThird} → ${k.heapMbLastThird} MB · RSS ${k.rssMbFirstThird} → ${k.rssMbLastThird} MB (first → last third)`);
}
console.log('\nlatency (ms)        status     p50     p95     max');
for (const [e, l] of Object.entries(result.latency)) console.log(`${e.padEnd(20)}${String(l.status).padStart(6)}${String(l.p50).padStart(8)}${String(l.p95).padStart(8)}${String(l.max).padStart(8)}`);
if (jsonOut) {
  writeFileSync(jsonOut, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`\nwritten to ${jsonOut}`);
}
