import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { createFmt, type Fmt } from './format';
import { useMemo } from 'react';

export function useFmt(): Fmt {
  const { locale } = useI18n();
  return useMemo(() => createFmt(locale), [locale]);
}

/** Re-renders every `ms` while visible — for countdowns and relative times. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    }, ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** Element width via ResizeObserver, for responsive SVG charts. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Animated number: eases from the previous value to the new one. */
export function useTween(target: number, duration = 520): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const motion = document.documentElement.dataset.motion;
    if (motion === 'off' || motion === 'reduced' || !Number.isFinite(target) || !Number.isFinite(current.current)) {
      current.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    const a = current.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const v = a + (target - a) * (1 - Math.pow(1 - p, 4));
      current.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Interrupted mid-flight: the next run starts from wherever we got to.
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}
