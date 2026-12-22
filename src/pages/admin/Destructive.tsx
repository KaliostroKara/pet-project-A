import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { ErrorNote } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys } from '../../hooks/queries.ts';
import { useCommand, type CommandResult } from '../../hooks/useCommand.ts';
import { api, type AdminUser, type RemovalReason } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';

interface Props { actorId: string; user: AdminUser; onClose: () => void }

function useRefresh(actorId: string) {
  const queryClient = useQueryClient();
  return () => Promise.all([keys.adminUsers, keys.leaderboard, keys.me, keys.adminLedger, keys.adminDeposits, keys.hall].map((key) =>
    queryClient.invalidateQueries({ queryKey: key(actorId) })));
}

export function ResetPlayer({ actorId, user, onClose }: Props) {
  const refresh = useRefresh(actorId);
  const toast = useToast();
  const command = useCommand(actorId, 'club');
  const [clear, setClear] = useState(false);
  const [error, setError] = useState<unknown>();

  const settle = async (result: CommandResult<{ balance: number }> | null) => {
    if (!result) return;
    if (result.type === 'refused') return setError(result.error);
    if (result.type === 'not_applied') return setError(uk.command.notApplied);
    toast(result.type === 'done' ? fill(uk.admin.resetDone, { amount: formatChips(result.value.balance) }) : uk.lobby.recoveredApplied, 'reset');
    await refresh();
    onClose();
  };

  return (
    <ConfirmDialog
      title={uk.admin.resetTitle} name={user.username} action={uk.admin.reset} disabled={command.phase !== 'idle'} onCancel={onClose}
      onConfirm={() => {
        setError(undefined);
        void command.run((id) => api.adminResetPlayer(user.id, clear, id)).then(settle);
      }}
    >
      <p>{uk.admin.resetText}</p>
      {user.is_test && (
        <label className="flex min-h-11 items-start gap-3">
          <input type="checkbox" className="mt-1 size-6 shrink-0 accent-flame" checked={clear} onChange={(e) => setClear(e.target.checked)} />
          {uk.admin.clearHistory}
        </label>
      )}
      <CommandStatus phase={command.phase} onCheck={() => void command.check().then(settle)} />
      {error !== undefined && <ErrorNote error={error} />}
    </ConfirmDialog>
  );
}

/** Safe to repeat: the server finishes a removal that stopped halfway. */
export function DeleteUser({ actorId, user, onClose }: Props) {
  const refresh = useRefresh(actorId);
  const toast = useToast();
  const [reason, setReason] = useState<RemovalReason>(user.is_test ? 'test_cleanup' : 'erasure_request');
  const remove = useMutation({
    mutationFn: () => api.deleteUser(user.id, reason),
    onSuccess: () => toast(uk.admin.removed, 'remove'),
    onSettled: refresh,
  });
  return (
    <ConfirmDialog title={uk.admin.removeTitle} name={user.username} action={uk.admin.remove} disabled={remove.isPending} onCancel={onClose} onConfirm={() => remove.mutate()}>
      <p>{uk.admin.removeText}</p>
      <label className="flex flex-col gap-1 font-semibold">
        {uk.admin.reason}
        <select value={reason} onChange={(e) => setReason(e.target.value as RemovalReason)} className="min-h-11 rounded-md border border-line bg-ink px-3 font-normal">
          {user.is_test && <option value="test_cleanup">{uk.admin.reasons.test_cleanup}</option>}
          <option value="erasure_request">{uk.admin.reasons.erasure_request}</option>
        </select>
      </label>
      {remove.isError && <ErrorNote error={remove.error} />}
    </ConfirmDialog>
  );
}
