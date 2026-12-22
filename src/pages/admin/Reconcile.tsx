import { useQuery } from '@tanstack/react-query';
import { Loaded } from '../../components/ui/Loaded.tsx';
import { Button, Card } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api } from '../../lib/api.ts';
import { formatChips, formatSigned } from '../../lib/format.ts';

export function Reconcile() {
  const { data: me } = useMe();
  const rows = useQuery({ queryKey: keys.adminReconcile(me?.id ?? ''), queryFn: api.adminReconcile, enabled: !!me, staleTime: 0 });
  return (
    <>
      <Button variant="secondary" className="self-start" disabled={rows.isFetching} onClick={() => void rows.refetch()}>{uk.command.checkAgain}</Button>
      <Loaded query={rows}>
        {(found) => (found.length === 0 ? <p className="text-lg">✓ {uk.admin.reconcileOk}</p> : (
          <ul className="grid gap-3">
            {found.map((r) => (
              <li key={r.user_id}>
                <Card>
                  <h2 className="truncate text-lg normal-case">{r.username}</h2>
                  <p className="text-alarm">{fill(uk.admin.reconcileBad, { balance: formatChips(r.balance), ledger: formatChips(r.ledger_sum), diff: formatSigned(r.diff) })}</p>
                </Card>
              </li>
            ))}
          </ul>
        ))}
      </Loaded>
    </>
  );
}
