import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, Card, ErrorNote, Field, Loading } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { useCommand, type CommandResult } from '../../hooks/useCommand.ts';
import { api, type AdminDeposit } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';

type Status = AdminDeposit['status'];
const filters: Array<{ status: Status | null; label: string }> = [
  { status: 'pending', label: uk.admin.filterPending },
  { status: 'approved', label: uk.admin.filterApproved },
  { status: 'rejected', label: uk.admin.filterRejected },
  { status: null, label: uk.admin.filterAll },
];
const when = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short' });

function DepositCard({ deposit, disabled, onReview }: {
  deposit: AdminDeposit; disabled: boolean; onReview: (approve: boolean, comment: string) => void;
}) {
  const [comment, setComment] = useState('');
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3">
        <h2 className="mr-auto min-w-0 truncate text-lg normal-case">{deposit.username}</h2>
        <span className="text-sm text-muted">{uk.cashier.status[deposit.status]}</span>
      </div>
      <p className="font-heading text-xl">{formatChips(deposit.amount)}</p>
      <time dateTime={deposit.created_at} className="text-sm text-muted">{when.format(new Date(deposit.created_at))}</time>
      {deposit.comment && <p className="break-words">{deposit.comment}</p>}
      {deposit.status === 'pending' && (
        <>
          <Field label={uk.admin.reviewComment} maxLength={500} value={comment} disabled={disabled} onChange={(e) => setComment(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={disabled} onClick={() => onReview(true, comment.trim())}>{uk.admin.approve}</Button>
            <Button variant="secondary" disabled={disabled} onClick={() => onReview(false, comment.trim())}>{uk.admin.reject}</Button>
          </div>
        </>
      )}
    </Card>
  );
}

export function Deposits() {
  const { data: me } = useMe();
  const actorId = me?.id ?? '';
  const queryClient = useQueryClient();
  const toast = useToast();
  const command = useCommand(actorId, 'club');
  const [status, setStatus] = useState<Status | null>('pending');
  const [error, setError] = useState<unknown>();
  const deposits = useQuery({
    queryKey: [...keys.adminDeposits(actorId), status],
    queryFn: () => api.adminListDeposits(status),
    enabled: actorId !== '',
    refetchOnMount: 'always',
  });

  const settle = async (result: CommandResult<{ status: Status }> | null) => {
    if (result?.type === 'refused') setError(result.error);
    if (result?.type === 'not_applied') setError(uk.command.notApplied);
    if (result?.type === 'recovered') toast(uk.lobby.recoveredApplied, 'review');
    if (result?.type === 'done') toast(uk.admin.reviewed[result.value.status === 'approved' ? 'approved' : 'rejected'], 'review');
    await Promise.all([keys.adminDeposits, keys.adminUsers, keys.me, keys.deposits].map((key) =>
      queryClient.invalidateQueries({ queryKey: key(actorId) })));
  };
  const review = async (id: string, approve: boolean, comment: string) => {
    setError(undefined);
    await settle(await command.run((requestId) => api.adminReviewDeposit(id, approve, comment, requestId)));
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <Button key={f.label} variant={f.status === status ? 'primary' : 'secondary'} aria-pressed={f.status === status} onClick={() => setStatus(f.status)}>{f.label}</Button>
        ))}
      </div>
      <CommandStatus phase={command.phase} onCheck={() => void command.check().then(settle)} />
      {error !== undefined && <ErrorNote error={error} />}
      {!deposits.data ? (deposits.isError ? <ErrorNote error={deposits.error} onRetry={() => void deposits.refetch()} /> : <Loading />)
        : deposits.data.length === 0 ? <p className="text-muted">{uk.admin.depositsEmpty}</p> : (
          <ul className="grid gap-3 md:grid-cols-2">
            {deposits.data.map((d) => (
              <li key={d.id}>
                <DepositCard deposit={d} disabled={command.phase !== 'idle'} onReview={(approve, comment) => void review(d.id, approve, comment)} />
              </li>
            ))}
          </ul>
        )}
    </>
  );
}
