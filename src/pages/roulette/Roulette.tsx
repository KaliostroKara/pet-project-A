import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { colorOf, type RouletteBet, type RouletteForce, type RouletteOutcome } from '../../../supabase/functions/_shared/engine/index.ts';
import { BalanceLine } from '../../components/BalanceLine.tsx';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { useMascot } from '../../components/mascot/MascotProvider.tsx';
import { RoundSummary } from '../../components/RoundSummary.tsx';
import { Button, Card, ErrorNote, Loading } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe, usePublicConfig } from '../../hooks/queries.ts';
import { useCommand, type CommandResult } from '../../hooks/useCommand.ts';
import { useReducedMotion } from '../../hooks/useReducedMotion.ts';
import { api, readRoulette, type Me, type PlayResponse, type PublicConfig } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';
import { rouletteReactions } from '../../lib/reactions.ts';
import { BettingTable } from './BettingTable.tsx';
import { chipValues } from './table.ts';
import { restingAt, rotationTo, Wheel } from './Wheel.tsx';

type Scenario = '' | 'zero' | 'win' | 'loss' | 'number';

const pill = { green: 'bg-felt', red: 'bg-rouge', black: 'bg-ink' };
const NumberPill = ({ n }: { n: number }) => (
  <span className={`grid size-8 place-items-center rounded border border-cream/60 font-heading font-bold ${pill[colorOf(n)]}`}>{n}</span>
);

export function Roulette() {
  const { data: me } = useMe();
  const config = usePublicConfig();
  if (config.isError && !config.data) return <ErrorNote error={config.error} onRetry={() => void config.refetch()} />;
  if (!me || me.balance === null || !config.data) return <Loading />;
  return <Game me={me} liveBalance={me.balance} config={config.data} />;
}

function Game({ me, liveBalance, config }: { me: Me; liveBalance: number; config: PublicConfig }) {
  const queryClient = useQueryClient();
  const mascot = useMascot();
  const command = useCommand(me.id, 'game');
  const durationMs = useReducedMotion() ? 300 : 4000;

  const [chip, setChip] = useState<number | null>(null);
  const [bets, setBets] = useState<RouletteBet[]>([]);
  const [scenario, setScenario] = useState<Scenario>('');
  const [forcedNumber, setForcedNumber] = useState('0');
  const [rotation, setRotation] = useState<number | null>(null);
  /** Balance to show until the wheel stops. */
  const [held, setHeld] = useState<number | null>(null);
  const [result, setResult] = useState<RouletteOutcome | null>(null);
  const [error, setError] = useState<unknown>();
  const timer = useRef(0);
  useEffect(() => () => {
    if (timer.current === 0) return;
    // Left while the wheel was turning: the round is settled, so show its balance elsewhere.
    window.clearTimeout(timer.current);
    void queryClient.invalidateQueries({ queryKey: [me.id] });
  }, [queryClient, me.id]);

  const recent = useQuery({
    queryKey: [...keys.rounds(me.id), 'roulette', 10], queryFn: () => api.getRounds(me.id, 10, 'roulette'),
    refetchOnWindowFocus: false, // a refresh during the spin would give the result away
  });
  const history = (recent.data ?? []).map((r) => readRoulette(r.outcome)).filter((o) => o !== null);
  const saved = history[0];
  const shown = result ?? saved ?? null;
  const angle = rotation ?? restingAt(saved?.number ?? 0);

  const chips = chipValues(config.min_bet);
  const value = chip !== null && chips.includes(chip) ? chip : chips.includes(100) ? 100 : chips[0]!;
  const total = bets.reduce((sum, b) => sum + b.amount, 0);
  const balance = held ?? liveBalance;
  const spinning = held !== null;
  const locked = spinning || command.phase !== 'idle';
  const forced = Number(forcedNumber);
  const validForce = scenario !== 'number' || (/^\d+$/.test(forcedNumber) && forced <= 36);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.me(me.id) }),
    queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
    queryClient.invalidateQueries({ queryKey: keys.rounds(me.id) }),
    queryClient.invalidateQueries({ queryKey: keys.ledger(me.id) }),
    queryClient.invalidateQueries({ queryKey: keys.leaderboard(me.id) }),
  ]);

  const reveal = async (outcome: RouletteOutcome) => {
    setResult(outcome);
    await refresh();
    setHeld(null);
  };

  const settle = async (answer: CommandResult<PlayResponse> | null) => {
    if (answer?.type === 'done') {
      const { outcome, events, loseStreak } = answer.value;
      setRotation(rotationTo(outcome.number, angle));
      timer.current = window.setTimeout(() => {
        timer.current = 0;
        void reveal(outcome);
        mascot.react(events, rouletteReactions, {
          payout: outcome.totalPayout, loseStreak,
          values: { amount: formatChips(outcome.totalPayout - outcome.totalBet) },
        });
      }, durationMs);
      return;
    }
    if (answer?.type === 'recovered') {
      // The wheel is not replayed for a saved result, and the mascot stays silent.
      const outcome = readRoulette(answer.receipt.result.outcome);
      if (outcome) {
        setRotation(restingAt(outcome.number));
        return reveal(outcome);
      }
    }
    if (answer?.type === 'not_applied') setError(uk.command.notApplied);
    if (answer?.type === 'refused') setError(answer.error);
    await refresh();
    setHeld(null);
  };

  const spin = async () => {
    const force: RouletteForce | undefined = scenario === '' ? undefined : scenario === 'number' ? { number: forced } : scenario;
    setError(undefined);
    setResult(null);
    setHeld(liveBalance);
    setScenario('');
    await settle(await command.run((id) => api.play({ game: 'roulette', bets, ...(force === undefined ? {} : { force }) }, id)));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl">{uk.rouletteName}</h1>
        <BalanceLine balance={balance} isTest={me.is_test} />
      </div>

      <div className="grid items-center gap-4 md:grid-cols-2">
        <Wheel rotation={angle} durationMs={spinning ? durationMs : 0} />
        <Card className="flex min-h-40 flex-col gap-3">
          <div role="status" className="flex flex-col gap-3">
            {spinning ? <p className="font-heading text-xl">{uk.game.spinning}</p> : shown && (
              <>
                <h2 className="text-sm text-muted">{result ? uk.game.result : uk.game.last}</h2>
                <p className="flex items-center gap-3 text-lg">
                  <NumberPill n={shown.number} /> {uk.roulette[shown.color]}
                </p>
                <RoundSummary stake={shown.totalBet} payout={shown.totalPayout} />
              </>
            )}
          </div>
          <div>
            <h2 className="mb-2 text-sm text-muted">{uk.roulette.lastNumbers}</h2>
            {recent.isError && !recent.data ? <ErrorNote error={recent.error} onRetry={() => void recent.refetch()} />
              : history.length > 0 ? <ol className="flex flex-wrap gap-1">{history.map((o, i) => <li key={i}><NumberPill n={o.number} /></li>)}</ol>
                : <p className="text-sm text-muted">{recent.isPending ? uk.common.loading : uk.roulette.noNumbers}</p>}
          </div>
        </Card>
      </div>

      <CommandStatus phase={command.phase} onCheck={() => void command.check().then(settle)} />
      {error !== undefined && <ErrorNote error={error} />}

      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3">
        <div role="radiogroup" aria-label={uk.roulette.chip} className="flex flex-wrap gap-2">
          {chips.map((v) => (
            <button
              key={v} type="button" role="radio" aria-checked={v === value} onClick={() => setChip(v)}
              className="min-h-12 min-w-12 rounded-full border-2 border-dashed border-line bg-panel px-3 font-heading font-bold aria-checked:border-ink aria-checked:bg-gold aria-checked:text-ink"
            >
              {v.toLocaleString('uk-UA')}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{uk.roulette.tableHint}</p>
        <BettingTable
          bets={bets} winning={spinning ? null : result?.number ?? null}
          disabled={locked || bets.length >= config.roulette_max_bets}
          onPlace={(shape) => setBets((all) => [...all, { ...shape, amount: value } as RouletteBet])}
        />
        <div className="flex flex-wrap items-center gap-3">
          <p className="grow">
            {uk.roulette.total}: <strong className="font-heading text-xl text-gold">{formatChips(total)}</strong>{' '}
            <span className="text-sm text-muted">
              {fill(uk.roulette.entries, { count: String(bets.length), max: String(config.roulette_max_bets) })}
            </span>
          </p>
          <Button variant="secondary" disabled={bets.length === 0} onClick={() => setBets((all) => all.slice(0, -1))}>{uk.roulette.undo}</Button>
          <Button variant="secondary" disabled={bets.length === 0} onClick={() => setBets([])}>{uk.roulette.clear}</Button>
        </div>
        {total > balance && <p className="text-alarm">{uk.errors.insufficient_funds}</p>}
        {me.is_test && (
          <details className="rounded-md border border-flame p-3">
            <summary className="min-h-11 cursor-pointer content-center">{uk.game.scenario}</summary>
            <div className="flex flex-wrap gap-2 pt-2">
              <select
                aria-label={uk.game.scenario} value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}
                className="min-h-11 rounded-md border border-line bg-panel px-3"
              >
                <option value="">{uk.game.noScenario}</option>
                {Object.entries(uk.roulette.scenarios).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
              {scenario === 'number' && (
                <input
                  aria-label={uk.roulette.number} inputMode="numeric" value={forcedNumber} onChange={(e) => setForcedNumber(e.target.value)}
                  className="min-h-11 w-20 rounded-md border border-line bg-panel px-3"
                />
              )}
            </div>
          </details>
        )}
        <Button className="min-h-14 text-xl" disabled={bets.length === 0 || total > balance || !validForce} onClick={() => void spin()}>
          {uk.spin}
        </Button>
      </fieldset>
    </div>
  );
}
