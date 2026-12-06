import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface TipRow {
  label: string;
  value: string;
  color?: string;
}

export interface TipState {
  x: number;
  y: number;
  title: string;
  rows: TipRow[];
}

/** Pointer-anchored tooltip, flipped and clamped so it never leaves the pane. */
export function ChartTip({ tip }: { tip: TipState | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!tip || !ref.current) return setPos(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const pad = 8;
    let left = tip.x + 14;
    if (left + width > window.innerWidth - pad) left = tip.x - width - 14;
    let top = tip.y - height - 12;
    if (top < pad) top = tip.y + 16;
    setPos({ left: Math.max(pad, left), top: Math.min(top, window.innerHeight - height - pad) });
  }, [tip]);
  if (!tip) return null;
  return createPortal(
    <div ref={ref} className="tip" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }} role="tooltip">
      <div className="tip__title">{tip.title}</div>
      {tip.rows.map((r) => (
        <div className="tip__row" key={r.label}>
          {r.color && <span className="swatch" style={{ background: r.color }} />}
          <span className="k">{r.label}</span>
          <span className="v">{r.value}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function TipHost({ children }: { children: (show: (t: TipState | null) => void) => ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  return (
    <>
      {children(setTip)}
      <ChartTip tip={tip} />
    </>
  );
}
