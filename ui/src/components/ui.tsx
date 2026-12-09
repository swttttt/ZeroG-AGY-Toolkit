import { Loader2, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { DataTier } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { useTween } from '../lib/hooks';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  icon?: LucideIcon;
  loading?: boolean;
  iconOnly?: boolean;
};

export function Button({ variant = 'default', size = 'md', icon: Icon, loading, iconOnly, className = '', children, disabled, ...rest }: ButtonProps) {
  const cls = ['btn', variant !== 'default' && `btn--${variant}`, size === 'sm' && 'btn--sm', iconOnly && 'btn--icon', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Loader2 className="spin" /> : Icon ? <Icon /> : null}
      {!iconOnly && children}
    </button>
  );
}

export function Card({
  title,
  icon: Icon,
  actions,
  footer,
  children,
  className = '',
  bodyClass = '',
  style,
  id,
}: {
  /** A mark for settings search (data-setting). */
  id?: string;
  title?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClass?: string;
  style?: React.CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style} data-setting={id}>
      {(title || actions) && (
        <header className="card__head">
          {title && (
            <h2 className="card__title">
              {Icon && <Icon />}
              {title}
            </h2>
          )}
          {actions && <div className="card__actions">{actions}</div>}
        </header>
      )}
      <div className={`card__body ${bodyClass}`}>{children}</div>
      {footer && <footer className="card__foot">{footer}</footer>}
    </section>
  );
}

export function Badge({ tone, icon: Icon, children, title }: { tone?: 'ok' | 'warn' | 'bad' | 'info' | 'accent'; icon?: LucideIcon; children: ReactNode; title?: string }) {
  return (
    <span className={`badge ${tone ? `badge--${tone}` : ''}`} title={title}>
      {Icon && <Icon />}
      {children}
    </span>
  );
}

export function Dot({ tone, live }: { tone?: 'ok' | 'warn' | 'bad'; live?: boolean }) {
  return <span className={`dot ${tone ? `dot--${tone}` : ''} ${live ? 'dot--live' : ''}`} aria-hidden />;
}

/** Where a number came from — official, parsed from logs, or estimated. */
export function TierTag({ tier }: { tier: DataTier }) {
  const { t } = useI18n();
  return (
    <span className={`tier tier--${tier}`} title={t(`tier.${tier}Hint`)}>
      {t(`tier.${tier}`)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Skeleton({ width = '100%', height = 12, style }: { width?: number | string; height?: number | string; style?: React.CSSProperties }) {
  return <span className="skel" style={{ width, height, ...style }} aria-hidden />;
}

/** An option with an icon shows the icon alone; its label becomes the button's name and tooltip. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: LucideIcon }[]; onChange: (v: T) => void; label?: string }) {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new options move the buttons, so the thumb is measured again
  useLayoutEffect(() => {
    const el = refs.current.get(value);
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
  }, [value, options]);
  return (
    <div className="seg" role="group" aria-label={label}>
      {thumb && <span className="seg__thumb" style={{ left: thumb.left, width: thumb.width }} />}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`seg__item ${o.icon ? 'seg__item--icon' : ''}`}
          aria-pressed={o.value === value}
          aria-label={o.icon ? o.label : undefined}
          title={o.icon ? o.label : undefined}
          ref={(el) => {
            if (el) refs.current.set(o.value, el);
          }}
          onClick={() => onChange(o.value)}
        >
          {o.icon ? <o.icon aria-hidden="true" /> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Meter({ value, tone, label }: { value: number; tone?: 'ok' | 'warn' | 'bad'; label?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={`meter ${tone ? `meter--${tone}` : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}>
      <div className="meter__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Number that eases between values when data refreshes. */
export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const v = useTween(value);
  return <span className="num">{format(Math.abs(v - value) < 0.5 ? value : v)}</span>;
}

export function Stat({ label, value, sub, tier, icon: Icon, children }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tier?: DataTier; icon?: LucideIcon; children?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat__label">
        {Icon && <Icon />}
        <span className="truncate">{label}</span>
        {tier && <TierTag tier={tier} />}
      </div>
      <div className="stat__value">{value}</div>
      {sub && <div className="stat__sub">{sub}</div>}
      {children}
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {aside}
    </div>
  );
}
