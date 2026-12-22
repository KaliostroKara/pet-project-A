/** Converts the owner's PNG files in assets-src/ to WebP in public/assets/ and lists them for the app. */
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

/** Every file name the app knows (SPEC 8.6), with the largest width of each folder. */
const folders: Record<string, { width: number; names: string[] }> = {
  mascots: { width: 512, names: ['major', 'taras'].flatMap((m) => ['sly', 'happy', 'angry', 'money'].map((e) => `${m}_${e}`)) },
  bg: { width: 1600, names: ['bg_lobby_wide', 'bg_lobby_tall', 'bg_roulette', 'bg_slots', 'bg_island'] },
  banners: { width: 1600, names: ['banner_satellite', 'banner_installment', 'banner_course', 'banner_bonus'] },
  symbols: { width: 256, names: ['sabre', 'eagle', 'envelope', 'loaf', 'trident', 'mace', 'patriot', 'liberty', 'A', 'K', 'Q', 'J'] },
  fx: { width: 1024, names: ['fx_bus', 'fx_blackout', 'fx_lendlease', 'fx_envelopes', 'fx_confiscated'] },
  ui: { width: 1024, names: ['satellite_bar', 'satellite_rocket'] },
};

const flag = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1]! : fallback;
};
const source = flag('--from', 'assets-src');
const target = flag('--to', 'public/assets');
const manifest = flag('--manifest', 'src/content/assets.json');

const done: string[] = [];
const missing: string[] = [];
await rm(target, { recursive: true, force: true }); // generated files only
for (const [folder, { width, names }] of Object.entries(folders)) {
  const present = new Set(await readdir(join(source, folder)).catch(() => [] as string[]));
  for (const file of present) {
    if (!file.endsWith('.png') || !names.includes(file.slice(0, -4))) console.warn(`Ignored: ${folder}/${file} is not a name from SPEC 8.6`);
  }
  for (const name of names) {
    if (!present.has(`${name}.png`)) {
      missing.push(`${folder}/${name}`);
      continue;
    }
    const output = join(target, folder, `${name}.webp`);
    await mkdir(join(target, folder), { recursive: true });
    await sharp(join(source, folder, `${name}.png`)).resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toFile(output);
    console.log(`${folder}/${name}.webp ${Math.ceil((await stat(output)).size / 1024)} kB`);
    done.push(`${folder}/${name}`);
  }
}
await writeFile(manifest, `${JSON.stringify(done, null, 2)}\n`);
console.log(`${done.length} images ready, ${missing.length} missing${missing.length ? `: ${missing.join(', ')}` : ''}`);
