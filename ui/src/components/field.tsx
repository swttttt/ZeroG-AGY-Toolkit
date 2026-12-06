import type { ReactNode } from 'react';

/** A settings row: label and hint on the left, the control on the right. */
export function Field({
  id,
  label,
  hint,
  children,
  stack,
}: {
  /** The setting's mark, for settings search (data-setting). */
  id?: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  /** Control on its own full-width line under the label (long inputs). */
  stack?: boolean;
}) {
  return (
    <div className={stack ? 'field field--stack' : 'field'} data-setting={id}>
      <div>
        <div className="field__label">{label}</div>
        {hint && <div className="field__hint">{hint}</div>}
      </div>
      <div className="field__control">{children}</div>
    </div>
  );
}
