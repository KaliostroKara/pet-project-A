import { AnimatePresence } from 'framer-motion';
import * as m from 'framer-motion/m';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface ToastItem {
  key: string;
  text: string;
}

/** Shows a short message. A second call with the same key replaces the first. */
type ShowToast = (text: string, key?: string) => void;

const ToastContext = createContext<ShowToast | null>(null);
const VISIBLE_MS = 6000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((key: string) => {
    window.clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    setItems((all) => all.filter((t) => t.key !== key));
  }, []);

  const show = useCallback<ShowToast>((text, key = text) => {
    window.clearTimeout(timers.current.get(key));
    setItems((all) => [...all.filter((t) => t.key !== key), { key, text }]);
    timers.current.set(key, window.setTimeout(() => dismiss(key), VISIBLE_MS));
  }, [dismiss]);

  useEffect(() => {
    const active = timers.current;
    return () => active.forEach((id) => window.clearTimeout(id));
  }, []);

  return (
    <ToastContext value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4">
        <AnimatePresence>
          {items.map((t) => (
            <m.button
              key={t.key}
              type="button"
              onClick={() => dismiss(t.key)}
              initial={{ opacity: 0, y: -24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="pointer-events-auto min-h-11 max-w-md rounded-md border-2 border-ink bg-gold px-4 py-2 font-semibold text-ink shadow-lg"
            >
              {t.text}
            </m.button>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}

export function useToast(): ShowToast {
  const show = use(ToastContext);
  if (!show) throw new Error('useToast outside ToastProvider');
  return show;
}
