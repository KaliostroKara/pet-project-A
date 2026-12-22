/**
 * Release gate for the built site (SPEC 13): no secrets, no wallet code, no unfilled values.
 * Usage: npm run build && npm run check:release
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const failures: string[] = [];
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(js|css|html|json|svg)$/.test(f.name))
  .map((f) => join(f.parentPath, f.name));
if (files.length === 0) throw new Error('dist is empty: run npm run build first');

const banned: Array<[string, RegExp]> = [
  // supabase-js names the prefix itself, so only a prefix with a key behind it counts.
  ['secret key', /sb_secret_[\w-]{8,}|service_role/],
  ['wallet code', /@solana|solana:|signTransaction|spl-token|phantom|solflare|devnet\.solana/i],
];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const [name, pattern] of banned) {
    const found = pattern.exec(text)?.[0];
    if (found) failures.push(`${file}: ${name}, "${found}"`);
  }
}
for (const [file, pattern] of [['vercel.json', /<PROJECT_REF>/], ['src/content/site.ts', /\{\{(CONTACT_EMAIL|SUPABASE_REGION)\}\}/g]] as const) {
  for (const value of readFileSync(file, 'utf8').match(pattern) ?? []) failures.push(`${file}: value left for the owner, "${value}"`);
}

for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(`${files.length} files checked, ${failures.length} problems`);
process.exitCode = failures.length > 0 ? 1 : 0;
