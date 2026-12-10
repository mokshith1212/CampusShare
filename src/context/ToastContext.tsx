import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Check, AlertCircle, X } from 'lucide-react';

interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'error';
  leaving?: boolean;
}

interface ToastContextValue {
  notify: (message: string, tone?: 'success' | 'error') => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Record<number, number>>({});

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timersRef.current[id]);
    delete timersRef.current[id];
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 150);
  }, []);

  const scheduleDismiss = useCallback(
    (id: number, delay = 3600) => {
      window.clearTimeout(timersRef.current[id]);
      timersRef.current[id] = window.setTimeout(() => dismiss(id), delay);
    },
    [dismiss]
  );

  const notify = useCallback(
    (message: string, tone: 'success' | 'error' = 'success') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      scheduleDismiss(id, 3600);
    },
    [scheduleDismiss]
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-item ${t.tone === 'error' ? 'toast-item--error' : ''} ${
              t.leaving ? 'is-leaving' : ''
            }`}
            onMouseEnter={() => window.clearTimeout(timersRef.current[t.id])}
            onMouseLeave={() => scheduleDismiss(t.id, 1800)}
          >
            {t.tone === 'error' ? (
              <AlertCircle size={16} color="#E9B2AA" style={{ flexShrink: 0 }} />
            ) : (
              <Check size={16} color="#A8B49A" style={{ flexShrink: 0 }} />
            )}
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="toast-item__close"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
