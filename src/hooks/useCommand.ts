import { useRef, useState } from 'react';
import { ApiError, type ReceiptKind } from '../lib/api.ts';
import { addPending, clearPending, listPending, resolvePending, wasApplied, type ResolvedReceipt } from '../lib/pending.ts';

export type CommandPhase = 'idle' | 'sending' | 'checking' | 'unknown';

export type CommandResult<T> =
  | { type: 'done'; value: T }
  /** The answer was lost, but the server confirms that the command took effect. */
  | { type: 'recovered'; receipt: ResolvedReceipt }
  | { type: 'not_applied' }
  | { type: 'refused'; error: unknown };

/**
 * Sends confirmed actions of one kind. One confirmation is one request id. A lost answer is looked
 * up on the server and never sent again (SPEC 5.4, 8.4). While an action is unresolved, also one left
 * by an earlier page, the phase is `unknown` and no new action starts.
 */
export function useCommand(userId: string, kind: ReceiptKind) {
  const unresolved = () => listPending(userId).find((c) => c.kind === kind);
  const [phase, setPhase] = useState<CommandPhase>(() => (unresolved() ? 'unknown' : 'idle'));
  const busy = useRef(false);

  const enter = (next: CommandPhase) => {
    busy.current = next === 'sending' || next === 'checking';
    setPhase(next);
  };

  /** Null means that the result is still unknown. */
  const lookUp = async (): Promise<Exclude<CommandResult<never>, { type: 'done' }> | null> => {
    const command = unresolved();
    if (!command) {
      enter('idle');
      return null;
    }
    enter('checking');
    try {
      const receipt = await resolvePending(userId, command);
      enter(unresolved() ? 'unknown' : 'idle');
      return wasApplied(receipt) ? { type: 'recovered', receipt } : { type: 'not_applied' };
    } catch {
      enter(unresolved() ? 'unknown' : 'idle');
      return null;
    }
  };

  const run = async <T>(send: (requestId: string) => Promise<T>): Promise<CommandResult<T> | null> => {
    if (busy.current || unresolved()) return null;
    const requestId = crypto.randomUUID();
    addPending(userId, requestId, kind);
    enter('sending');
    try {
      const value = await send(requestId);
      clearPending(userId, requestId);
      enter('idle');
      return { type: 'done', value };
    } catch (error) {
      const refused = error instanceof ApiError && !error.outcomeUnknown && error.code !== 'request_conflict';
      if (!refused) return lookUp();
      clearPending(userId, requestId);
      enter('idle');
      return { type: 'refused', error };
    }
  };

  const check = async () => (busy.current ? null : lookUp());

  return { phase, run, check };
}
