import type { ReactNode } from 'react';
import { uk } from '../content/uk.ts';

/** QA only: one forced result for the next spin. */
export function ScenarioPicker<T extends string>({ options, value, onChange, children }: {
  options: Record<T, string>; value: T | ''; onChange: (value: T | '') => void; children?: ReactNode;
}) {
  return (
    <details className="rounded-md border border-flame p-3">
      <summary className="min-h-11 cursor-pointer content-center">{uk.game.scenario}</summary>
      <div className="flex flex-wrap gap-2 pt-2">
        <select
          aria-label={uk.game.scenario} value={value} onChange={(e) => onChange(e.target.value as T | '')}
          className="min-h-11 rounded-md border border-line bg-panel px-3"
        >
          <option value="">{uk.game.noScenario}</option>
          {(Object.entries(options) as Array<[T, string]>).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        {children}
      </div>
    </details>
  );
}
