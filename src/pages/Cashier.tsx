import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { BalanceLine } from '../components/BalanceLine.tsx';
import { CommandStatus } from '../components/CommandStatus.tsx';
import { useMascot } from '../components/mascot/MascotProvider.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { Button, Card, ErrorNote, Field, Loading } from '../components/ui/index.tsx';
import { fill, uk } from '../content/uk.ts';
import { keys, useDeposits, useMe, usePublicConfig } from '../hooks/queries.ts';
import { useCommand, type CommandResult } from '../hooks/useCommand.ts';
import { api, type Me } from '../lib/api.ts';
import { requestedLine, withdrawnLine } from '../lib/deposits.ts';
import { formatChips, parseAmount } from '../lib/format.ts';
import type { Line } from '../lib/reactions.ts';

const day = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short' });

function Requests({ userId }: { userId: string }) {
  const deposits = useDeposits(userId);
  return (
    <Card>
      <h2 className="mb-2 text-xl">{uk.cashier.requests}</h2>
      {!deposits.data ? (deposits.isError ? <ErrorNote error={deposits.error} onRetry={() => void deposits.refetch()} /> : <Loading />)
        : deposits.data.length === 0 ? <p className="text-muted">{uk.cashier.noRequests}</p> : (
          <ul>
            {deposits.data.map((d) => (
              <li key={d.id} className="border-b border-line py-2 last:border-0">
                <p className="flex flex-wrap justify-between gap-x-3">
                  <span className="font-heading text-lg">{formatChips(d.amount)}</span>
                  <span className={d.status === 'approved' ? 'text-gold' : d.status === 'rejected' ? 'text-alarm' : ''}>{uk.cashier.status[d.status]}</span>
                </p>
                <time dateTime={d.created_at} className="text-sm text-muted">{day.format(new Date(d.created_at))}</time>
                {d.comment && <p className="break-words text-sm">{d.comment}</p>}
              </li>
            ))}
          </ul>
        )}
    </Card>
  );
}

function CashierPage({ me, balance }: { me: Me; balance: number }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { say } = useMascot();
  const config = usePublicConfig();
  const deposits = useDeposits(me.id);
  const command = useCommand(me.id, 'club');
  const [depositText, setDepositText] = useState('');
  const [withdrawText, setWithdrawText] = useState('');
  const [confirming, setConfirming] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ form: 'deposit' | 'withdraw' | null; error: unknown }>();

  const busy = command.phase !== 'idle';
  const waiting = deposits.data?.some((d) => d.status === 'pending') ?? false;
  const ask = parseAmount(depositText);
  const askable = ask !== null && !!config.data && ask >= config.data.deposit_min && ask <= config.data.deposit_max;
  const debit = parseAmount(withdrawText);

  const settle = async (result: CommandResult<unknown> | null, form: 'deposit' | 'withdraw' | null, done?: { text: string; line: Line }) => {
    if (result?.type === 'done' && done) {
      toast(done.text, 'cashier');
      say(done.line);
    }
    if (result?.type === 'recovered') toast(uk.lobby.recoveredApplied, 'cashier');
    if (result?.type === 'refused') setFailed({ form, error: result.error });
    else if (result?.type === 'not_applied') setFailed({ form, error: uk.command.notApplied });
    else if (result) {
      setDepositText('');
      setWithdrawText('');
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.me(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.deposits(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.ledger(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
    ]);
  };

  const request = async (event: FormEvent) => {
    event.preventDefault();
    if (ask === null) return;
    setFailed(undefined);
    const result = await command.run((id) => api.requestDeposit(ask, id));
    await settle(result, 'deposit', { text: uk.cashier.asked, line: requestedLine(ask) });
  };
  const withdraw = async (amount: number) => {
    setConfirming(null);
    setFailed(undefined);
    const result = await command.run((id) => api.withdraw(amount, id));
    await settle(result, 'withdraw', { text: fill(uk.cashier.withdrawn, { amount: formatChips(amount) }), line: withdrawnLine(amount) });
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl">{uk.cashier.title}</h1>
      <BalanceLine balance={balance} isTest={me.is_test} />
      <CommandStatus phase={command.phase} onCheck={() => void command.check().then((r) => settle(r, null))} />
      {failed?.form === null && <ErrorNote error={failed.error} />}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <form onSubmit={(e) => void request(e)} className="flex flex-col gap-3">
            <h2 className="text-xl">{uk.deposit}</h2>
            {config.isError && <ErrorNote error={config.error} onRetry={() => void config.refetch()} />}
            <Field
              label={uk.admin.amount} inputMode="numeric" autoComplete="off" value={depositText} disabled={busy || waiting}
              hint={config.data && fill(uk.cashier.depositHint, { min: formatChips(config.data.deposit_min), max: formatChips(config.data.deposit_max) })}
              onChange={(e) => setDepositText(e.target.value)}
            />
            {waiting && <p>{uk.cashier.waiting}</p>}
            {failed?.form === 'deposit' && <ErrorNote error={failed.error} />}
            <Button type="submit" disabled={busy || waiting || !askable}>{uk.cashier.ask}</Button>
          </form>
        </Card>
        <Card>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setConfirming(debit);
            }}
            className="flex flex-col gap-3"
          >
            <h2 className="text-xl">{uk.withdraw}</h2>
            <Field
              label={uk.admin.amount} inputMode="numeric" autoComplete="off" value={withdrawText} disabled={busy}
              hint={fill(uk.cashier.withdrawHint, { max: formatChips(balance) })}
              onChange={(e) => setWithdrawText(e.target.value)}
            />
            {failed?.form === 'withdraw' && <ErrorNote error={failed.error} />}
            <Button type="submit" disabled={busy || debit === null || debit > balance}>{uk.withdraw}</Button>
          </form>
        </Card>
        <Requests userId={me.id} />
      </div>
      {confirming !== null && (
        <Dialog title={uk.cashier.confirmTitle} onCancel={() => setConfirming(null)}>
          <p className="font-semibold">{uk.cashier.joke}</p>
          <dl className="grid grid-cols-2 gap-2">
            <dt>{uk.cashier.debit}</dt><dd className="text-right font-heading text-lg">{formatChips(confirming)}</dd>
            <dt>{uk.cashier.left}</dt><dd className="text-right font-heading text-lg">{formatChips(balance - confirming)}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setConfirming(null)}>{uk.common.cancel}</Button>
            <Button disabled={confirming > balance} onClick={() => void withdraw(confirming)}>{uk.cashier.confirm}</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function Cashier() {
  const { data: me } = useMe();
  if (!me || me.balance === null) return <Loading page />;
  return <CashierPage me={me} balance={me.balance} />;
}
