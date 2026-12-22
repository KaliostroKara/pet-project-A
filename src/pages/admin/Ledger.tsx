import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, ErrorNote, Loading } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, type AdminLedgerRow } from '../../lib/api.ts';
import { formatChips, formatSigned } from '../../lib/format.ts';

const PAGE = 50;
const when = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'medium' });

export function Ledger() {
  const { data: me } = useMe();
  const actorId = me?.id ?? '';
  const [userId, setUserId] = useState('');
  const users = useQuery({ queryKey: [...keys.adminUsers(actorId), null], queryFn: () => api.adminListUsers(null), enabled: !!me });
  const pages = useInfiniteQuery({
    queryKey: [...keys.adminLedger(actorId), userId],
    queryFn: ({ pageParam }) => api.adminLedger(userId || null, PAGE, pageParam),
    initialPageParam: null as AdminLedgerRow | null,
    getNextPageParam: (last) => (last.length === PAGE ? last.at(-1) : undefined),
    enabled: !!me,
    staleTime: 0,
  });
  const rows = pages.data?.pages.flat();

  return (
    <>
      <label className="flex flex-col gap-1 font-semibold">
        {uk.admin.ledgerUser}
        <select value={userId} onChange={(e) => setUserId(e.target.value)} className="min-h-11 rounded-md border border-line bg-panel px-3 font-normal">
          <option value="">{uk.admin.ledgerAll}</option>
          {users.data?.map((u) => <option key={u.id} value={u.id}>{u.username}</option>)}
        </select>
      </label>
      {!rows ? (pages.isError ? <ErrorNote error={pages.error} onRetry={() => void pages.refetch()} /> : <Loading />)
        : rows.length === 0 ? <p className="text-muted">{uk.history.noLedger}</p> : (
          <Card>
            <ul>
              {rows.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 border-b border-line py-3 last:border-0">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.username}</p>
                    <p className="text-sm">{uk.history.types[r.type]}</p>
                    {r.comment && <p className="break-words text-sm">{r.comment}</p>}
                    {r.created_by_name && <p className="truncate text-sm text-muted">{fill(uk.admin.by, { name: r.created_by_name })}</p>}
                    <time dateTime={r.created_at} className="text-sm text-muted">{when.format(new Date(r.created_at))}</time>
                  </div>
                  <p className="shrink-0 text-right">
                    <span className="block font-heading text-lg">{formatSigned(r.amount)}</span>
                    <span className="text-sm text-muted">{fill(uk.history.balanceAfter, { amount: formatChips(r.balance_after) })}</span>
                  </p>
                </li>
              ))}
            </ul>
            {pages.isError && <ErrorNote error={pages.error} />}
            {pages.hasNextPage && (
              <Button variant="secondary" className="w-full" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>{uk.history.more}</Button>
            )}
          </Card>
        )}
    </>
  );
}
