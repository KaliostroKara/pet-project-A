import { useState } from 'react';
import Markdown from 'react-markdown';
import { uk } from '../content/uk.ts';
import { usePublicConfig } from '../hooks/queries.ts';
import { bundleIsCurrent, consentItems } from '../lib/legal.ts';
import { ErrorNote } from './ui/index.tsx';

/** Four mandatory acknowledgements. Reports true only when every box is ticked. */
export function ConsentChecks({ onChange }: { onChange: (complete: boolean) => void }) {
  const [checked, setChecked] = useState(() => consentItems.map(() => false));

  const toggle = (index: number) => {
    const next = checked.map((value, i) => (i === index ? !value : value));
    setChecked(next);
    onChange(next.every(Boolean));
  };

  return (
    <ul className="flex flex-col gap-1">
      {consentItems.map((item, i) => (
        <li key={item}>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
            <input type="checkbox" checked={checked[i]} onChange={() => toggle(i)} className="mt-0.5 size-6 shrink-0 accent-flame" />
            <span>
              <Markdown
                components={{
                  p: ({ children }) => <>{children}</>,
                  a: ({ href, children }) => (
                    <a href={href} target="_blank" rel="noopener" className="py-3 text-flame underline underline-offset-4">{children}</a>
                  ),
                }}
              >
                {item}
              </Markdown>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Whether the texts in this bundle may be presented for consent right now (SPEC 8.1). */
export function useConsentAllowed() {
  const config = usePublicConfig();
  const current = config.data ? bundleIsCurrent(config.data) : false;
  return {
    allowed: current && !config.isError,
    notice: config.isError ? (
      <ErrorNote error={uk.legal.configError} onRetry={() => void config.refetch()} />
    ) : config.data && !current ? (
      <div role="alert" className="rounded-md border border-alarm p-3">
        <p className="font-semibold">{uk.legal.updatePage}</p>
        <p className="text-sm">{uk.legal.updatePageHint}</p>
      </div>
    ) : null,
  };
}
