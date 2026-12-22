import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, ErrorNote, Field } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys } from '../../hooks/queries.ts';
import { useCommand, type CommandResult } from '../../hooks/useCommand.ts';
import { api, type AdminUser } from '../../lib/api.ts';
import { parseSignedAmount } from '../../lib/format.ts';

export function AdjustBalance({ actorId, user, onDone }: { actorId: string; user: AdminUser; onDone: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [amountText, setAmountText] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<unknown>();
  const command = useCommand(actorId, 'club');
  const amount = parseSignedAmount(amountText);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.adminUsers(actorId) }),
    queryClient.invalidateQueries({ queryKey: keys.me(actorId) }),
    queryClient.invalidateQueries({ queryKey: keys.leaderboard(actorId) }),
  ]);

  const settle = async (result: CommandResult<unknown> | null) => {
    if (!result) return;
    if (result.type === 'refused') return setError(result.error);
    if (result.type === 'not_applied') return setError(uk.command.notApplied);
    toast(uk.admin.applied, 'adjust');
    await refresh();
    onDone();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (amount === null) return;
    setError(undefined);
    await settle(await command.run((id) => api.adminAdjustBalance(user.id, amount, comment.trim(), id)));
  };

  if (command.phase === 'checking' || command.phase === 'unknown') {
    return <CommandStatus phase={command.phase} onCheck={() => void command.check().then(settle)} />;
  }

  const sending = command.phase === 'sending';
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 border-t border-line pt-3">
      <Field label={uk.admin.amount} hint={uk.admin.amountHint} inputMode="text" value={amountText} disabled={sending} onChange={(e) => setAmountText(e.target.value)} />
      <Field label={uk.admin.comment} hint={uk.admin.commentHint} maxLength={500} value={comment} disabled={sending} onChange={(e) => setComment(e.target.value)} />
      {error !== undefined && <ErrorNote error={error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={sending || amount === null || comment.trim() === ''}>{uk.admin.apply}</Button>
        <Button variant="secondary" disabled={sending} onClick={onDone}>{uk.common.cancel}</Button>
      </div>
    </form>
  );
}
