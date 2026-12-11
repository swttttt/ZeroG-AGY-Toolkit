import { Activity } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { AgentsResponse } from '../../../src/shared/api';
import { ChartTip, type TipState } from '../charts/ChartTip';
import { EmptyState } from '../components/states';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useWidth } from '../lib/hooks';
import { StateDot } from './tasks-parts';

/** Hour or day labels. In a narrow pane only every k-th tick is labelled, and none runs into "now". */
function TimelineAxis({ ticks, from, span, days }: { ticks: number[]; from: number; span: number; days: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [ref, width] = useWidth<HTMLDivElement>();
  const shown = useMemo(() => {
    if (!width) return [];
    const minGap = days ? 64 : 48;
    const px = (x: number) => ((x - from) / span) * width;
    const every = ticks.length > 1 ? Math.max(1, Math.ceil(minGap / (px(ticks[1]!) - px(ticks[0]!)))) : 1;
    return ticks.filter((x, i) => i % every === 0 && width - px(x) >= minGap && px(x) >= minGap / 2);
  }, [ticks, width, from, span, days]);
  return (
    <div className="timeline__axis" aria-hidden ref={ref}>
      {shown.map((x) => (
        <span key={x} className="timeline__tick" style={{ left: `${((x - from) / span) * 100}%` }}>
          {days ? fmt.shortDay(x) : fmt.clock(x)}
        </span>
      ))}
      <span className="timeline__tick timeline__tick--now" style={{ left: '100%' }}>
        {t('tasks.now')}
      </span>
    </div>
  );
}

interface TimelineProps {
  data: AgentsResponse;
  /** How many lanes are drawn (the rest wait for "show more"). */
  limit: number;
  selected?: string;
  onSelect: (id: string) => void;
  onMore: () => void;
}

/** Memoised: the page's clock and a poll that brought back the same reply leave it alone. */
export const Timeline = memo(function Timeline({ data, limit, selected, onSelect, onMore }: TimelineProps) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [tip, setTip] = useState<TipState | null>(null);
  const from = Date.parse(data.window.from);
  const to = Date.parse(data.window.to);
  const span = Math.max(1, to - from);
  const active = useMemo(() => data.agents.filter((a) => a.spans.length > 0), [data.agents]);
  const lanes = active.length > limit ? active.slice(0, limit) : active;

  const ticks = useMemo(() => {
    const out: number[] = [];
    const hours = data.window.hours;
    if (hours > 48) {
      const d = new Date(from);
      d.setHours(24, 0, 0, 0);
      for (; d.getTime() < to; d.setDate(d.getDate() + 1)) out.push(d.getTime());
    } else {
      const step = (hours <= 6 ? 1 : 3) * 3_600_000;
      const d = new Date(from);
      d.setMinutes(0, 0, 0);
      let x = d.getTime() + 3_600_000;
      while (new Date(x).getHours() % (step / 3_600_000) !== 0) x += 3_600_000;
      for (; x < to; x += step) out.push(x);
    }
    return out;
  }, [from, to, data.window.hours]);

  const pct = (ms: number) => `${((ms - from) / span) * 100}%`;
  if (!lanes.length) return <EmptyState icon={Activity} title={t('tasks.noActivity')} desc={t('tasks.noActivityDesc')} />;

  return (
    <div className="timeline" onMouseLeave={() => setTip(null)}>
      <TimelineAxis ticks={ticks} from={from} span={span} days={data.window.hours > 48} />
      {/* A list of buttons: role="listitem" on the button itself would hide that it can be pressed. */}
      <ul className="timeline__lanes">
        {lanes.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={`timeline__lane ${a.id === selected ? 'is-selected' : ''}`}
              onClick={() => onSelect(a.id)}
              aria-label={a.title || a.id}
              aria-current={a.id === selected ? 'true' : undefined}
            >
              <span className="timeline__label">
                <StateDot state={a.state} />
                <span className="truncate">{a.title || a.id.slice(0, 8)}</span>
              </span>
              <span className="timeline__track">
                {ticks.map((x) => (
                  <span key={x} className="timeline__grid" style={{ left: pct(x) }} />
                ))}
                {a.spans.map(([s, e], i) => {
                  const start = Date.parse(s);
                  const end = Date.parse(e);
                  const live = a.state !== 'idle' && i === a.spans.length - 1;
                  return (
                    <span
                      key={s}
                      className={`timeline__bar ${live ? 'is-live' : ''}`}
                      style={{ left: pct(start), width: `max(3px, ${((end - start) / span) * 100}%)` }}
                      onMouseMove={(ev) =>
                        setTip({
                          x: ev.clientX,
                          y: ev.clientY,
                          title: a.title || a.id.slice(0, 8),
                          rows: [
                            { label: t('tasks.spanTime'), value: `${fmt.clock(start)} – ${live ? t('tasks.now') : fmt.clock(end)}` },
                            { label: t('tasks.spanLength'), value: fmt.duration(end - start) },
                          ],
                        })
                      }
                    />
                  );
                })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {active.length > limit && (
        <div className="pad center">
          <Button size="sm" variant="ghost" onClick={onMore}>
            {t('common.showMore', { n: active.length - limit })}
          </Button>
        </div>
      )}
      <ChartTip tip={tip} />
    </div>
  );
});
