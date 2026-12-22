import { motion } from 'framer-motion';
import { uk } from '../../content/uk.ts';
import { assetUrl } from '../../lib/assets.ts';
import type { Emotion, Mascot } from '../../lib/phrases.ts';

export function MascotBubble({ mascot, emotion, text, onDismiss }: {
  mascot: Mascot; emotion: Emotion; text: string; onDismiss: () => void;
}) {
  const image = assetUrl(`mascots/${mascot}_${emotion}`);
  const name = uk.mascots[mascot];
  return (
    <motion.button
      type="button"
      onClick={onDismiss}
      initial={{ opacity: 0, x: -48 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0 }}
      className="pointer-events-auto flex w-full max-w-md items-end gap-2 text-left"
    >
      {image ? (
        <img src={image} alt="" className="size-20 shrink-0 object-contain" />
      ) : (
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full border-2 border-flame bg-panel font-heading text-2xl font-bold text-flame">
          {name[0]}
        </span>
      )}
      <span className="min-w-0 grow rounded-lg rounded-bl-none border-2 border-ink bg-cream px-3 py-2 text-ink shadow-lg">
        <span className="block font-heading text-sm font-bold uppercase">{name}</span>
        <span className="block break-words">{text}</span>
      </span>
    </motion.button>
  );
}
