import { useEffect, useRef } from 'react';
import { createCometEngine, type CometEngine, type EffectLevel, type EffectPalette } from '../../../src/shared/comet';

interface Props {
  level: EffectLevel;
  palette: EffectPalette;
  speed: number;
  state: 'running' | 'waiting';
  /** The input box effect is on. */
  ring: boolean;
  /** The sidebar effect is on. */
  row: boolean;
  theme: string;
  labels: { input: string; row: string; other: string; model: string; meta: string };
}

/**
 * A miniature of Antigravity's input box and sidebar, lit by the same comet engine that runs in
 * Antigravity's window, so what you pick here is what you get there.
 */
export function EffectPreview({ level, palette, speed, state, ring, row, theme, labels }: Props) {
  const engine = useRef<CometEngine | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const ringLayer = useRef<HTMLSpanElement>(null);
  const rowHost = useRef<HTMLDivElement>(null);
  const rowLayer = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const e = createCometEngine();
    engine.current = e;
    const onVisibility = () => e.hold(document.hidden);
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      e.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const place = (on: boolean, layer: HTMLSpanElement | null, host: HTMLDivElement | null, kind: 'ring' | 'row') => {
      if (!layer || !host) return;
      if (on) e.sync(layer, host, { kind, level, palette, speed, state, theme });
      else {
        e.drop(layer);
        layer.replaceChildren();
        layer.removeAttribute('style');
      }
    };
    place(ring, ringLayer.current, shell.current, 'ring');
    place(row, rowLayer.current, rowHost.current, 'row');
  }, [level, palette, speed, state, ring, row, theme]);

  return (
    <div className="fx-stage" aria-hidden="true">
      <div className="fx-side">
        <div className="fx-row is-current" ref={rowHost}>
          <span className="fx-layer" ref={rowLayer} />
          <span className="fx-row__t">{labels.row}</span>
          <span className={`fx-row__m ${state === 'waiting' ? 'is-wait' : ''}`}>{labels.meta}</span>
        </div>
        <div className="fx-row">
          <span className="fx-row__t">{labels.other}</span>
        </div>
      </div>
      <div className="fx-main">
        <div className="fx-shell" ref={shell}>
          <span className="fx-layer" ref={ringLayer} />
          <div className="fx-card">
            <span className="fx-ph">{labels.input}</span>
            <div className="fx-bar">
              <span>＋</span>
              <span>{labels.model}</span>
              <span className="fx-stop">
                <i />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
