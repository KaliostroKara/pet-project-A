import * as z from 'zod';
import { api, ApiError, type Receipt, type ReceiptKind } from './api.ts';

/**
 * Commands sent to the server whose result is not known yet (SPEC 5.4, 8.4).
 * Only the opaque request id and its kind are stored, per account, for this browser session.
 */
const Pending = z.array(z.object({ id: z.uuid(), kind: z.enum(['club', 'game']) }));
export type PendingCommand = z.infer<typeof Pending>[number];

const storageKey = (userId: string) => `patrioty.pending.${userId}`;

export function listPending(userId: string): PendingCommand[] {
  try {
    return Pending.parse(JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? '[]'));
  } catch {
    return [];
  }
}

function store(userId: string, commands: PendingCommand[]): void {
  if (commands.length === 0) sessionStorage.removeItem(storageKey(userId));
  else sessionStorage.setItem(storageKey(userId), JSON.stringify(commands));
}

export function addPending(userId: string, id: string, kind: ReceiptKind): void {
  store(userId, [...listPending(userId), { id, kind }]);
}

export function clearPending(userId: string, id: string): void {
  store(userId, listPending(userId).filter((c) => c.id !== id));
}

export function clearAllPending(userId: string): void {
  sessionStorage.removeItem(storageKey(userId));
}

export type ResolvedReceipt = NonNullable<Receipt>;
export const wasApplied = (receipt: ResolvedReceipt): boolean => receipt.action !== 'not_applied';

/**
 * Asks the server for the final fate of one command. The id is forgotten once the answer is
 * final. A missing answer throws and keeps the id, so nothing is assumed about the command.
 */
export async function resolvePending(userId: string, command: PendingCommand): Promise<ResolvedReceipt> {
  let receipt: Receipt;
  try {
    receipt = await api.getClubReceipt(command.id, command.kind, true);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'forbidden') clearPending(userId, command.id);
    throw error;
  }
  if (receipt === null) throw new ApiError('internal'); // a resolving lookup always has an answer
  clearPending(userId, command.id);
  return receipt;
}
