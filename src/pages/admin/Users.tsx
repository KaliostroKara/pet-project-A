import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, ErrorNote, Loading } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, type AdminUser } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';
import { AdjustBalance } from './AdjustBalance.tsx';
import { DeleteUser, ResetPlayer } from './Destructive.tsx';

type Status = AdminUser['status'];

const filters: Array<{ status: Status | null; label: string }> = [
  { status: null, label: uk.admin.filterAll },
  { status: 'pending', label: uk.admin.filterPending },
  { status: 'approved', label: uk.admin.filterApproved },
  { status: 'blocked', label: uk.admin.filterBlocked },
];

const statusText: Record<Status, string> = {
  pending: uk.admin.statusPending,
  approved: uk.admin.statusApproved,
  blocked: uk.admin.statusBlocked,
};

function UserCard({ user, actorId }: { user: AdminUser; actorId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<'adjust' | 'reset' | 'remove' | null>(null);
  const close = () => setOpen(null);
  const self = user.id === actorId;

  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.adminUsers(actorId) }),
      queryClient.invalidateQueries({ queryKey: keys.leaderboard(actorId) }),
      queryClient.invalidateQueries({ queryKey: keys.me(actorId) }),
    ]),
  });
  const setStatus = (status: Status) => change.mutate(() => api.adminSetStatus(user.id, status));

  if (user.erasure_state !== 'none') {
    return (
      <Card className="flex flex-col gap-3">
        <h2 className="truncate text-lg normal-case">{user.username}</h2>
        <p className="text-alarm">{uk.admin.erasing}</p>
        <Button onClick={() => setOpen('remove')}>{uk.admin.finishRemoval}</Button>
        {open === 'remove' && <DeleteUser actorId={actorId} user={user} onClose={close} />}
      </Card>
    );
  }
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto min-w-0 truncate text-lg normal-case">{user.username}</h2>
        {user.role === 'admin' && <span className="text-sm text-gold">{uk.admin.roleAdmin}</span>}
        {user.is_test && <Badge>{uk.common.testBadge}</Badge>}
        <span className="text-sm text-muted">{statusText[user.status]}</span>
      </div>
      <p className="font-heading text-xl">{formatChips(user.balance)}</p>
      <div className="flex flex-wrap gap-2">
        {self ? (
          <span className="inline-flex min-h-11 items-center text-muted">{uk.admin.self}</span>
        ) : (
          <>
            {user.status === 'pending' && <Button disabled={change.isPending} onClick={() => setStatus('approved')}>{uk.admin.approve}</Button>}
            {user.status === 'blocked'
              ? <Button disabled={change.isPending} onClick={() => setStatus('approved')}>{uk.admin.unblock}</Button>
              : <Button variant="secondary" disabled={change.isPending} onClick={() => setStatus('blocked')}>{uk.admin.block}</Button>}
            {user.role === 'player' && (
              <Button variant="secondary" disabled={change.isPending} onClick={() => change.mutate(() => api.adminSetTest(user.id, !user.is_test))}>
                {user.is_test ? uk.admin.unmarkTest : uk.admin.markTest}
              </Button>
            )}
          </>
        )}
        {open !== 'adjust' && <Button variant="secondary" onClick={() => setOpen('adjust')}>{uk.admin.adjust}</Button>}
        <Button variant="secondary" onClick={() => setOpen('reset')}>{uk.admin.reset}</Button>
        {!self && <Button variant="secondary" onClick={() => setOpen('remove')}>{uk.admin.remove}</Button>}
      </div>
      {change.isError && <ErrorNote error={change.error} />}
      {open === 'adjust' && <AdjustBalance actorId={actorId} user={user} onDone={close} />}
      {open === 'reset' && <ResetPlayer actorId={actorId} user={user} onClose={close} />}
      {open === 'remove' && <DeleteUser actorId={actorId} user={user} onClose={close} />}
    </Card>
  );
}

export function UserList({ status, select }: { status: Status | null; select?: (user: AdminUser) => boolean }) {
  const { data: me } = useMe();
  const actorId = me?.id ?? '';
  const users = useQuery({
    queryKey: [...keys.adminUsers(actorId), status],
    queryFn: () => api.adminListUsers(status),
    enabled: actorId !== '',
    refetchOnMount: 'always',
  });

  if (users.isPending) return <Loading />;
  if (users.isError) return <ErrorNote error={users.error} onRetry={() => void users.refetch()} />;
  const shown = select ? users.data.filter(select) : users.data;
  if (shown.length === 0) return <p className="text-muted">{uk.admin.empty}</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {shown.map((user) => <li key={user.id}><UserCard user={user} actorId={actorId} /></li>)}
    </ul>
  );
}

export function Users() {
  const [status, setStatus] = useState<Status | null>(null);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <Button key={f.label} variant={f.status === status ? 'primary' : 'secondary'} aria-pressed={f.status === status} onClick={() => setStatus(f.status)}>
            {f.label}
          </Button>
        ))}
      </div>
      <UserList status={status} />
    </>
  );
}
