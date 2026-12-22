import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence } from 'framer-motion';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keys } from '../../hooks/queries.ts';
import { api, type Me } from '../../lib/api.ts';
import { PhrasePicker, type Emotion, type Mascot, type PhraseContext } from '../../lib/phrases.ts';
import { selectEvent, type Reaction } from '../../lib/reactions.ts';
import { MascotBubble } from './MascotBubble.tsx';

export interface Line extends Omit<PhraseContext, 'values'> {
  mascot: Mascot;
  emotion: Emotion;
  situation: string;
  values?: Record<string, string>;
}

interface MascotApi {
  /** Queues one phrase. Nothing is shown when no phrase fits the situation. */
  say: (line: Line) => void;
  /** Comments on a freshly settled round with at most one bubble. */
  react: (events: string[], reactions: Record<string, Reaction>, context: Omit<PhraseContext, 'values'> & { values?: Record<string, string> }) => void;
}

interface Bubble {
  id: number;
  mascot: Mascot;
  emotion: Emotion;
  text: string;
}

const MascotContext = createContext<MascotApi | null>(null);
const VISIBLE_MS = 6000;

export function MascotProvider({ me, children }: { me: Me; children: ReactNode }) {
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState<Bubble[]>([]);
  const [picker] = useState(() => new PhrasePicker());
  const nextId = useRef(0);
  const lastShownAt = useRef(-Infinity);
  const { id: userId, username } = me;
  const current = queue[0];
  const currentId = current?.id;

  const dismiss = useCallback((id: number) => setQueue((all) => all.filter((b) => b.id !== id)), []);

  useEffect(() => {
    if (currentId === undefined) return;
    lastShownAt.current = performance.now();
    const timer = window.setTimeout(() => dismiss(currentId), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [currentId, dismiss]);

  const value = useMemo<MascotApi>(() => {
    const say = async ({ mascot, emotion, situation, values, ...facts }: Line) => {
      const phrases = await queryClient.ensureQueryData({ queryKey: keys.phrases(userId), queryFn: api.getPhrases });
      const text = picker.pick(phrases, mascot, situation, { ...facts, values: { name: username, ...values } });
      if (text) setQueue((all) => [...all, { id: nextId.current++, mascot, emotion, text }]);
    };
    const quietly = (line: Line) => void say(line).catch(() => undefined); // a missing joke never blocks play
    return {
      say: quietly,
      react: (events, reactions, context) => {
        const event = selectEvent(events, performance.now() - lastShownAt.current);
        const reaction = event ? reactions[event] : undefined;
        if (event && reaction) quietly({ ...reaction, situation: event, ...context });
      },
    };
  }, [picker, queryClient, userId, username]);

  return (
    <MascotContext value={value}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-3 z-40 flex justify-center px-4">
        <AnimatePresence mode="wait">
          {current && <MascotBubble key={current.id} {...current} onDismiss={() => dismiss(current.id)} />}
        </AnimatePresence>
      </div>
    </MascotContext>
  );
}

export function useMascot(): MascotApi {
  const mascot = use(MascotContext);
  if (!mascot) throw new Error('useMascot outside MascotProvider');
  return mascot;
}
