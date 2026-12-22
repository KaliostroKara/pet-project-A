import { useEffect, useId, useRef, type ReactNode } from 'react';

/** A modal question. Escape and the browser's back gesture count as «cancel». */
export function Dialog({ title, onCancel, children }: { title: string; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border-2 border-flame bg-panel p-4 text-cream backdrop:bg-ink/80"
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} className="text-xl">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
