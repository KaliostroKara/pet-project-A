import { assetUrl } from '../lib/assets.ts';

/** Page background. `wide` replaces `tall` from 768 px. Nothing is drawn while the image is missing. */
export function Backdrop({ tall, wide = tall }: { tall: string; wide?: string }) {
  const [small, large] = [assetUrl(`bg/${tall}`), assetUrl(`bg/${wide}`)];
  if (!small || !large) return null;
  return (
    <picture aria-hidden className="pointer-events-none fixed inset-0 -z-10">
      <source media="(min-width: 768px)" srcSet={large} />
      <img src={small} alt="" className="size-full object-cover opacity-30" />
    </picture>
  );
}
