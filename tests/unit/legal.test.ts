import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LEGAL_DATE, LEGAL_VERSION } from '../../src/content/site.ts';
import { bundleIsCurrent, consentItems, legalTexts, reacceptance } from '../../src/lib/legal.ts';

const source = (name: string) => readFileSync(`content/legal/${name}.uk.md`, 'utf8');

it('labels every text with the bundled version (A46)', () => {
  for (const text of Object.values(legalTexts)) expect(text).toContain(`Версія ${LEGAL_VERSION} від ${LEGAL_DATE}`);
});

it('changes nothing but the placeholders', () => {
  for (const name of ['terms', 'privacy', 'satire'] as const) {
    const parts = source(name).split(/\{\{\w+\}\}/);
    let rest = legalTexts[name];
    for (const part of parts) {
      expect(rest).toContain(part);
      rest = rest.slice(rest.indexOf(part) + part.length);
    }
    expect(rest).toBe('');
  }
});

it('takes the four consents and the renewal notice verbatim', () => {
  expect(consentItems).toHaveLength(4);
  for (const item of consentItems) expect(source('consent')).toContain(`- [ ] ${item}\n`);
  expect(reacceptance.title).toBe('Умови оновилися');
  expect(reacceptance.text).toContain(`(версія ${LEGAL_VERSION})`);
});

it('accepts only an exact match of version and date', () => {
  expect(bundleIsCurrent({ terms_version: '1.3', terms_date: '2026-12-12' })).toBe(true);
  expect(bundleIsCurrent({ terms_version: '1.4', terms_date: '2026-12-12' })).toBe(false);
  expect(bundleIsCurrent({ terms_version: '1.3', terms_date: '2026-12-20' })).toBe(false);
});
