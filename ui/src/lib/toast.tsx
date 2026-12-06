import { CircleAlert, CircleCheck, Hand } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type Kind = 'ok' | 'warn' | 'bad';
export interface ToastAction {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  kind: Kind;
  message: string;
  action?: ToastAction;
}
type Push = (message: string, kind?: Kind, action?: ToastAction) => void;

const ToastContext = createContext<Push>(() => {});

let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback<Push>(
    (message, kind = 'ok', action) => {
      const id = ++seq;
      setToasts((list) => [...list.slice(-2), { id, kind, message, action }]);
      // Notices with an action stay long enough to be acted on.
      window.setTimeout(() => dismiss(id), action ? 9000 : kind === 'bad' ? 6000 : 3200);
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind} ${t.action ? 'toast--action' : ''}`}>
            {t.kind === 'ok' ? <CircleCheck /> : t.kind === 'warn' ? <Hand /> : <CircleAlert />}
            <span className="toast__text">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="toast__action"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
