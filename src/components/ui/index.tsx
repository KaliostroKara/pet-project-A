import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { uk } from '../../content/uk.ts';
import { errorText } from '../../lib/api.ts';

type Variant = 'primary' | 'secondary';

const variants: Record<Variant, string> = {
  primary: 'bg-flame text-ink enabled:hover:bg-gold',
  secondary: 'border border-line bg-panel text-cream enabled:hover:border-flame',
};

export function Button({
  variant = 'primary', className = '', type = 'button', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`min-h-11 rounded-md px-4 py-2 font-heading font-medium tracking-wide disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export function Field({
  label, hint, error, ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; error?: string | undefined }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <input
        id={id}
        aria-describedby={`${id}-hint`}
        aria-invalid={error ? true : undefined}
        className="min-h-11 w-full rounded-md border border-line bg-panel px-3 text-base text-cream aria-invalid:border-alarm"
        {...props}
      />
      <p id={`${id}-hint`} className={`min-h-5 text-sm ${error ? 'text-alarm' : 'text-muted'}`}>{error ?? hint}</p>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-line bg-panel p-4 ${className}`}>{children}</section>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="rounded bg-flame px-2 py-0.5 font-heading text-sm font-bold text-ink">{children}</span>;
}

/** `page` keeps the footer below the fold until the content arrives, so that nothing jumps. */
export function Loading({ page = false }: { page?: boolean }) {
  return <p role="status" className={`py-8 text-center text-muted ${page ? 'min-h-dvh' : ''}`}>{uk.common.loading}</p>;
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-alarm p-3">
      <p className="grow">{typeof error === 'string' ? error : errorText(error)}</p>
      {onRetry && <Button variant="secondary" onClick={onRetry}>{uk.common.retry}</Button>}
    </div>
  );
}
