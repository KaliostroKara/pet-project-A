import consentSource from '../../content/legal/consent.uk.md?raw';
import privacySource from '../../content/legal/privacy.uk.md?raw';
import satireSource from '../../content/legal/satire.uk.md?raw';
import termsSource from '../../content/legal/terms.uk.md?raw';
import { CONTACT_EMAIL, LEGAL_DATE, LEGAL_VERSION, RPC_PROVIDER, SUPABASE_REGION } from '../content/site.ts';

const values: Record<string, string> = {
  TERMS_VERSION: LEGAL_VERSION,
  TERMS_DATE: LEGAL_DATE,
  CONTACT_EMAIL,
  SUPABASE_REGION,
  RPC_PROVIDER,
};

/** Substitutes the {{…}} placeholders and changes nothing else in the approved text. */
export function renderLegal(source: string): string {
  return source.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}

export const legalTexts = {
  terms: renderLegal(termsSource),
  privacy: renderLegal(privacySource),
  satire: renderLegal(satireSource),
};

function pick(pattern: RegExp): string {
  const match = pattern.exec(consentSource)?.[1];
  if (match === undefined) throw new Error(`consent.uk.md: no match for ${pattern}`);
  return renderLegal(match);
}

/** The four consent lines, verbatim Markdown from consent.uk.md. */
export const consentItems: string[] = [...consentSource.matchAll(/^- \[ \] (.+)$/gm)].map((m) =>
  renderLegal(m[1] ?? ''),
);

export const reacceptance = {
  title: pick(/^Заголовок: \*\*(.+)\*\*$/m),
  text: pick(/^Текст: (.+)$/m),
};

/** True when the bundled texts are the ones the server currently publishes (SPEC 8.1). */
export function bundleIsCurrent(config: { terms_version: string; terms_date: string }): boolean {
  return config.terms_version === LEGAL_VERSION && config.terms_date === LEGAL_DATE;
}
