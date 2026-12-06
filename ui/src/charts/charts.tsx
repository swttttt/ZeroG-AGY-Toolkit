import { useId, useMemo, useState } from 'react';
import { useWidth } from '../lib/hooks';
import { ChartTip, type TipRow, type TipState } from './ChartTip';

/* Shared helpers ─────────────────────────────────────────────────────────── */

/** Steps whose quarters / halves are still round numbers. */
const QUARTER_STEPS = [1, 1.2, 1.6, 2, 4, 5, 6, 8, 10];
const HALF_STEPS = [1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10];

/** Smallest round axis maximum ≥ v, so the plot uses most of its height. */
export function niceMax(v: number, steps: readonly number[] = QUARTER_STEPS): number {
  if (!(v > 0)) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  return (steps.find((s) => f <= s + 1e-9) ?? 10) * exp;
}

/** Bar with 4px rounded data-end, square at the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/* Bar chart ──────────────────────────────────────────────────────────────── */

export interface BarDatum {
  key: string;
  /** Axis label; `title` (when set) heads the tooltip instead. */
  label: string;
  title?: string;
  value: number;
  rows: TipRow[];
}

/** Which bars get an axis label: every `every`th, counted from the newest, so the current bucket always has one. */
export const barLabeled = (i: number, count: number, every: number) => (count - 1 - i) % every === 0;

export function BarChart({ data, height = 180, color = 'var(--series-1)', format, ariaLabel }: { data: BarDatum[]; height?: number; color?: string; format: (n: number) => string; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const padL = 44;
  const padB = 22;
  const padT = 8;
  const plotW = Math.max(0, width - padL - 4);
  const plotH = height - padB - padT;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const slot = data.length ? plotW / data.length : 0;
  const gap = Math.max(2, Math.min(6, slot * 0.28));
  // Thin marks: a few buckets (months, years) must not turn into slabs.
  const barW = Math.max(1, Math.min(slot - gap, 44));
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 64))));

  return (
    <div ref={ref} className="chart" style={{ height }} onMouseLeave={() => (setHover(null), setTip(null))}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((v, i) => {
            const y = padT + plotH - (v / max) * plotH;
            return (
              <g key={i}>
                <line x1={padL} x2={width - 4} y1={y} y2={y} className={i === 0 ? 'axis' : 'grid'} />
                {i % 2 === 0 && (
                  <text x={padL - 8} y={y + 3.5} className="tick" textAnchor="end">
                    {format(v)}
                  </text>
                )}
              </g>
            );
          })}
          {data.map((d, i) => {
            const h = (d.value / max) * plotH;
            const x = padL + i * slot + (slot - barW) / 2;
            return (
              <g key={d.key}>
                <path d={barPath(x, padT + plotH - h, barW, h)} fill={color} opacity={hover === null || hover === i ? 1 : 0.45} className="bar" />
                {barLabeled(i, data.length, labelEvery) && (
                  <text x={x + barW / 2} y={height - 6} className="tick" textAnchor="middle">
                    {d.label}
                  </text>
                )}
                <rect
                  x={padL + i * slot}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  onMouseMove={(e) => {
                    setHover(i);
                    setTip({ x: e.clientX, y: e.clientY, title: d.title ?? d.label, rows: d.rows });
                  }}
                />
              </g>
            );
          })}
        </svg>
      )}
      <ChartTip tip={tip} />
    </div>
  );
}

/* Line chart with a reference limit ─────────────────────────────────────── */

export interface LinePoint {
  x: number;
  y: number;
  title: string;
  rows: TipRow[];
}

export function LineChart({ points, limit, limitLabel, height = 200, color = 'var(--series-1)', format, ariaLabel }: { points: LinePoint[]; limit?: number; limitLabel?: string; height?: number; color?: string; format: (n: number) => string; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const fillId = `line-fill-${useId().replace(/:/g, '')}`;
  const padL = 48;
  const padR = 8;
  const padT = 14;
  const padB = 20;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const max = niceMax(Math.max(limit ?? 0, ...points.map((p) => p.y), 0), HALF_STEPS);
  const xMax = Math.max(1, points.length - 1);
  const px = (i: number) => padL + (i / xMax) * plotW;
  const py = (v: number) => padT + plotH - (v / max) * plotH;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join('');
  const area = points.length ? `${path}L${px(points.length - 1)},${padT + plotH}L${px(0)},${padT + plotH}Z` : '';
  const ticks = [0, 0.5, 1].map((f) => f * max);

  return (
    <div ref={ref} className="chart" style={{ height }} onMouseLeave={() => (setHover(null), setTip(null))}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          onMouseMove={(e) => {
            if (!points.length) return;
            const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const i = Math.round(((e.clientX - rect.left - padL) / Math.max(1, plotW)) * xMax);
            const idx = Math.max(0, Math.min(points.length - 1, i));
            setHover(idx);
            setTip({ x: e.clientX, y: e.clientY, title: points[idx]!.title, rows: points[idx]!.rows });
          }}
        >
          <defs>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.22" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((v, i) => (
            <g key={i}>
              <line x1={padL} x2={width - padR} y1={py(v)} y2={py(v)} className={i === 0 ? 'axis' : 'grid'} />
              <text x={padL - 8} y={py(v) + 3.5} className="tick" textAnchor="end">
                {format(v)}
              </text>
            </g>
          ))}
          {limit !== undefined && limit > 0 && (
            <g>
              <line x1={padL} x2={width - padR} y1={py(limit)} y2={py(limit)} className="limit" />
              {limitLabel && (
                <text x={width - padR} y={py(limit) - 5} className="tick limit-label" textAnchor="end">
                  {limitLabel}
                </text>
              )}
            </g>
          )}
          <path d={area} fill={`url(#${fillId})`} />
          <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null && points[hover] && (
            <g>
              <line x1={px(hover)} x2={px(hover)} y1={padT} y2={padT + plotH} className="crosshair" />
              <circle cx={px(hover)} cy={py(points[hover]!.y)} r={4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      <ChartTip tip={tip} />
    </div>
  );
}

/* Sparkline ─────────────────────────────────────────────────────────────── */

export function Sparkline({ values, height = 32, color = 'var(--series-1)' }: { values: number[]; height?: number; color?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const max = Math.max(...values, 1);
  const n = Math.max(1, values.length - 1);
  const pts = values.map((v, i) => [(i / n) * width, height - 2 - (v / max) * (height - 4)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  return (
    <div ref={ref} style={{ height }} aria-hidden>
      {width > 0 && values.length > 1 && (
        <svg width={width} height={height}>
          <path d={`${d}L${width},${height}L0,${height}Z`} fill={color} opacity={0.12} />
          <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}

/* Ring (single fraction) ────────────────────────────────────────────────── */

export function Ring({ value, size = 64, stroke = 6, tone, children }: { value: number; size?: number; stroke?: number; tone: 'ok' | 'warn' | 'bad'; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--chart-track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`var(--${tone})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="ring__arc"
        />
      </svg>
      <div className="ring__label">{children}</div>
    </div>
  );
}

/* Segmented bar (parts of a whole) ──────────────────────────────────────── */

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function SegmentBar({ segments, total, height = 12, format, ariaLabel }: { segments: Segment[]; total?: number; height?: number; format: (n: number) => string; ariaLabel: string }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const sum = total ?? segments.reduce((s, x) => s + x.value, 0);
  return (
    <div className="segbar" role="img" aria-label={ariaLabel} onMouseLeave={() => setTip(null)}>
      <div className="segbar__track" style={{ height }}>
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <div
              key={s.key}
              className="segbar__seg"
              style={{ flexGrow: s.value, background: s.color }}
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, title: s.label, rows: [{ label: '', value: `${format(s.value)} · ${((s.value / Math.max(1, sum)) * 100).toFixed(1)}%`, color: s.color }] })}
            />
          ))}
        {total !== undefined && total > segments.reduce((a, s) => a + s.value, 0) && (
          <div className="segbar__rest" style={{ flexGrow: total - segments.reduce((a, s) => a + s.value, 0) }} />
        )}
      </div>
      <ChartTip tip={tip} />
    </div>
  );
}

/* Calendar heatmap ──────────────────────────────────────────────────────── */

export interface HeatDay {
  date: string;
  value: number;
  title: string;
  rows: TipRow[];
}

export function Heatmap({ days, weekdayLabels, ariaLabel }: { days: HeatDay[]; weekdayLabels: string[]; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const { cells, weeks, levels } = useMemo(() => {
    if (!days.length) return { cells: [], weeks: 0, levels: [0, 0, 0, 0] };
    const first = new Date(`${days[0]!.date}T00:00:00`);
    const offset = (first.getDay() + 6) % 7; // Monday-first rows
    const positive = days.map((d) => d.value).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p: number) => positive[Math.min(positive.length - 1, Math.floor(p * positive.length))] ?? 0;
    const lv = [q(0.25), q(0.5), q(0.75), q(1)];
    const out = days.map((d, i) => ({ ...d, col: Math.floor((i + offset) / 7), row: (i + offset) % 7 }));
    return { cells: out, weeks: Math.ceil((days.length + offset) / 7), levels: lv };
  }, [days]);
  const labelW = 22;
  const gap = 3;
  const cell = weeks ? Math.max(8, Math.min(16, Math.floor((width - labelW - gap * weeks) / weeks))) : 12;
  const level = (v: number) => (v <= 0 ? 0 : v <= levels[0]! ? 1 : v <= levels[1]! ? 2 : v <= levels[2]! ? 3 : 4);
  const h = 7 * (cell + gap);
  return (
    <div ref={ref} className="heat" onMouseLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={labelW + weeks * (cell + gap)} height={h} role="img" aria-label={ariaLabel}>
          {[0, 2, 4].map((r) => (
            <text key={r} x={0} y={r * (cell + gap) + cell - 2} className="tick">
              {weekdayLabels[r]}
            </text>
          ))}
          {cells.map((c) => (
            <rect
              key={c.date}
              x={labelW + c.col * (cell + gap)}
              y={c.row * (cell + gap)}
              width={cell}
              height={cell}
              rx={2.5}
              fill={`var(--seq-${level(c.value)})`}
              className="heat__cell"
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, title: c.title, rows: c.rows })}
            />
          ))}
        </svg>
      )}
      <ChartTip tip={tip} />
    </div>
  );
}

/* Time lines: several series on a real time axis ──────────────────────────── */

export interface TimeSeries {
  key: string;
  label: string;
  color: string;
  /** [epoch ms, value], oldest first. */
  points: [number, number][];
}

/**
 * Series on a shared time axis with a fixed 0..yMax scale. Readings farther
 * apart than `gapMs` are not joined: nothing was observed in between, so the
 * chart shows a gap instead of inventing a line.
 */
export function TimeLines({
  series,
  from,
  to,
  yMax = 1,
  gapMs,
  height = 220,
  formatY,
  formatTick,
  formatTime,
  ariaLabel,
}: {
  series: TimeSeries[];
  from: number;
  to: number;
  yMax?: number;
  gapMs: number;
  height?: number;
  formatY: (n: number) => string;
  formatTick: (t: number) => string;
  formatTime: (t: number) => string;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const padL = 44;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const span = Math.max(1, to - from);
  const px = (t: number) => padL + ((t - from) / span) * plotW;
  const py = (v: number) => padT + plotH - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH;
  const runs = useMemo(
    () =>
      series.map((s) => {
        const out: [number, number][][] = [];
        for (const p of s.points) {
          if (p[0] < from || p[0] > to) continue;
          const run = out.at(-1);
          if (run && p[0] - run.at(-1)![0] <= gapMs) run.push(p);
          else out.push([p]);
        }
        return out;
      }),
    [series, from, to, gapMs],
  );
  const tickCount = Math.max(2, Math.min(6, Math.floor(plotW / 110)));
  const xTicks = Array.from({ length: tickCount }, (_, i) => from + (i / (tickCount - 1)) * span);
  const yTicks = [0, 0.5, 1].map((f) => f * yMax);
  /** Last reading at or before `t`, if it is close enough to count. */
  const valueAt = (s: TimeSeries, t: number) => {
    let found: [number, number] | undefined;
    for (const p of s.points) {
      if (p[0] > t) break;
      found = p;
    }
    return found && t - found[0] <= gapMs ? found[1] : undefined;
  };

  return (
    <div>
      <div ref={ref} className="chart" style={{ height }} onMouseLeave={() => (setHover(null), setTip(null))}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={ariaLabel}
            onMouseMove={(e) => {
              const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
              const t = from + ((e.clientX - rect.left - padL) / Math.max(1, plotW)) * span;
              const at = Math.max(from, Math.min(to, t));
              setHover(at);
              const rows = series.flatMap((s) => {
                const v = valueAt(s, at);
                return v === undefined ? [] : [{ label: s.label, value: formatY(v), color: s.color }];
              });
              setTip({ x: e.clientX, y: e.clientY, title: formatTime(at), rows });
            }}
          >
            {yTicks.map((v, i) => (
              <g key={i}>
                <line x1={padL} x2={width - padR} y1={py(v)} y2={py(v)} className={i === 0 ? 'axis' : 'grid'} />
                <text x={padL - 8} y={py(v) + 3.5} className="tick" textAnchor="end">
                  {formatY(v)}
                </text>
              </g>
            ))}
            {xTicks.map((t, i) => (
              <text key={i} x={px(t)} y={height - 6} className="tick" textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>
                {formatTick(t)}
              </text>
            ))}
            {series.map((s, si) =>
              runs[si]!.map((run, ri) =>
                run.length === 1 ? (
                  <circle key={`${s.key}-${ri}`} cx={px(run[0]![0])} cy={py(run[0]![1])} r={2.5} fill={s.color} />
                ) : (
                  <path
                    key={`${s.key}-${ri}`}
                    d={run.map((p, i) => `${i ? 'L' : 'M'}${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join('')}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ),
              ),
            )}
            {hover !== null && (
              <g>
                <line x1={px(hover)} x2={px(hover)} y1={padT} y2={padT + plotH} className="crosshair" />
                {series.map((s) => {
                  const v = valueAt(s, hover);
                  return v === undefined ? null : <circle key={s.key} cx={px(hover)} cy={py(v)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />;
                })}
              </g>
            )}
          </svg>
        )}
        <ChartTip tip={tip} />
      </div>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span className="legend__item" key={s.key}>
              <span className="legend__swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
