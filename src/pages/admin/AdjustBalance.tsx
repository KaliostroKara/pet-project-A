import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, ErrorNote, Field } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys } from '../../hooks/queries.ts';
import { api, ApiError, type AdminUser } from '../../lib/api.ts';
import { parseSignedAmount } from '../../lib/format.ts';
import { addPending, clearPending, resolvePending } from '../../lib/pending.ts';

type Phase =
  | { name: 'edit'; error?: unknown }
  | { name: 'sending' }
  | { name: 'checking' }
  | { name: 'unknown'; requestId: string };

/** One confirmation is one request id. An unclear outcome is looked up, never sent again. */
export function AdjustBalance({ actorId, user, onDone }: { actorId: string; user: AdminUser; onDone: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [amountText, setAmountText] = useState('');
  const [comment, setComment] = useState('');
  const [phase, setPhase] = useState<Phase>({ name: 'edit' });
  const amount = parseSignedAmount(amountText);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.adminUsers(actorId) }),
    queryClient.invalidateQueries({ queryKey: keys.me(actorId) }),
    queryClient.invalidateQueries({ queryKey: keys.leaderboard(actorId) }),
  ]);

  const finish = async () => {
    toast(uk.admin.applied, 'adjust');
    await refresh();
    onDone();
  };

  const lookUp = async (requestId: string) => {
    setPhase({ name: 'checking' });
    try {
      if ((await resolvePending(actorId, { id: requestId, kind: 'club' })) === 'applied') return await finish();
      setPhase({ name: 'edit', error: uk.admin.notApplied });
    } catch {
      setPhase({ name: 'unknown', requestId });
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (amount === null || phase.name !== 'edit') return;
    const requestId = crypto.randomUUID();
    addPending(actorId, requestId, 'club');
    setPhase({ name: 'sending' });
    try {
      await api.adminAdjustBalance(user.id, amount, comment.trim(), requestId);
    } catch (error) {
      if (error instanceof ApiError && !error.outcomeUnknown && error.code !== 'request_conflict') {
        clearPending(actorId, requestId);
        return setPhase({ name: 'edit', error });
      }
      return lookUp(requestId);
    }
    clearPending(actorId, requestId);
    await finish();
  };

  if (phase.name === 'checking' || phase.name === 'unknown') {
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-3">
        <p role="status">{uk.admin.checking}</p>
        {phase.name === 'unknown' && (
          <Button variant="secondary" onClick={() => void lookUp(phase.requestId)}>{uk.admin.checkAgain}</Button>
        )}
      </div>
    );
  }

  const sending = phase.name === 'sending';
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 border-t border-line pt-3">
      <Field label={uk.admin.amount} hint={uk.admin.amountHint} inputMode="text" value={amountText} disabled={sending} onChange={(e) => setAmountText(e.target.value)} />
      <Field label={uk.admin.comment} hint={uk.admin.commentHint} maxLength={500} value={comment} disabled={sending} onChange={(e) => setComment(e.target.value)} />
      {phase.name === 'edit' && phase.error !== undefined && <ErrorNote error={phase.error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={sending || amount === null || comment.trim() === ''}>{uk.admin.apply}</Button>
        <Button variant="secondary" disabled={sending} onClick={onDone}>{uk.common.cancel}</Button>
      </div>
    </form>
  );
}
