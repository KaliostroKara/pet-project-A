import available from '../content/assets.json';

const files = new Set<string>(available);

/** URL of an optimised image such as «mascots/major_sly», or null while the owner has not provided it. */
export const assetUrl = (name: string): string | null => (files.has(name) ? `/assets/${name}.webp` : null);
