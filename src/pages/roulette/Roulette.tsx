import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { colorOf, type RouletteBet, type RouletteForce, type RouletteOutcome } from '../../../supabase/functions/_shared/engine/index.ts';
import { Backdrop } from '../../components/Backdrop.tsx';
import { BalanceLine } from '../../components/BalanceLine.tsx';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { useMascot } from '../../components/mascot/MascotProvider.tsx';
import { RoundSummary } from '../../components/RoundSummary.tsx';
import { ScenarioPicker } from '../../components/ScenarioPicker.tsx';
import { Button, Card, ErrorNote, Loading } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe, usePublicConfig } from '../../hooks/queries.ts';
import { useGame, type Settled } from '../../hooks/useGame.ts';
import { useReducedMotion } from '../../hooks/useReducedMotion.ts';
import { api, readRoulette, type Me, type PublicConfig } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';
import { rouletteLine } from '../../lib/reactions.ts';
import { BettingTable } from './BettingTable.tsx';
import { chipValues } from './table.ts';
import { restingAt, rotationTo, Wheel } from './Wheel.tsx';

type Scenario = keyof typeof uk.roulette.scenarios;

const pill = { green: 'bg-felt', red: 'bg-rouge', black: 'bg-ink' };
const NumberPill = ({ n }: { n: number }) => (
  <span className={`grid size-8 place-items-center rounded border border-cream/60 font-heading font-bold ${pill[colorOf(n)]}`}>{n}</span>
);

export function Roulette() {
  const { data: me } = useMe();
  const config = usePublicConfig();
  if (config.isError && !config.data) return <ErrorNote error={config.error} onRetry={() => void config.refetch()} />;
  if (!me || me.balance === null || !config.data) return <Loading page />;
  return <Game me={me} liveBalance={me.balance} config={config.data} />;
}

function Game({ me, liveBalance, config }: { me: Me; liveBalance: number; config: PublicConfig }) {
  const mascot = useMascot();
  const game = useGame(me, liveBalance);
  const durationMs = useReducedMotion() ? 300 : 4000;

  const [chip, setChip] = useState<number | null>(null);
  const [bets, setBets] = useState<RouletteBet[]>([]);
  const [scenario, setScenario] = useState<Scenario | ''>('');
  const [forcedNumber, setForcedNumber] = useState('0');
  const [rotation, setRotation] = useState<number | null>(null);
  const [result, setResult] = useState<RouletteOutcome | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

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
  const { balance, playing, locked } = game;
  const forced = Number(forcedNumber);
  const validForce = scenario !== 'number' || (/^\d+$/.test(forcedNumber) && forced <= 36);

  const show = async (settled: Settled | null) => {
    if (!settled) return;
    if (!settled.fresh) {
      // A saved result appears at once: no new wheel run and no mascot.
      const outcome = readRoulette(settled.outcome);
      if (outcome) {
        setRotation(restingAt(outcome.number));
        setResult(outcome);
      }
      return game.finish();
    }
    const { response } = settled;
    if (response.game !== 'roulette') return game.finish();
    const { outcome, events, loseStreak } = response;
    setRotation(rotationTo(outcome.number, angle));
    timer.current = window.setTimeout(() => {
      setResult(outcome);
      void game.finish();
      mascot.react(events, (event) => rouletteLine(event, outcome, loseStreak));
    }, durationMs);
  };

  const spin = async () => {
    const force: RouletteForce | undefined = scenario === '' ? undefined : scenario === 'number' ? { number: forced } : scenario;
    stage.current?.scrollIntoView({ block: 'start' });
    setResult(null);
    setScenario('');
    await show(await game.start({ game: 'roulette', bets, ...(force === undefined ? {} : { force }) }));
  };

  return (
    <div className="flex flex-col gap-4">
      <Backdrop tall="bg_roulette" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl">{uk.rouletteName}</h1>
        <BalanceLine balance={balance} isTest={me.is_test} />
      </div>

      <div ref={stage} className="grid scroll-mt-4 items-center gap-4 md:grid-cols-2">
        <Wheel rotation={angle} durationMs={playing ? durationMs : 0} />
        <Card className="flex min-h-40 flex-col gap-3">
          <div role="status" className="flex flex-col gap-3">
            {playing ? <p className="font-heading text-xl">{uk.game.spinning}</p> : shown && (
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

      <CommandStatus phase={game.phase} onCheck={() => void game.check().then(show)} />
      {game.error !== undefined && <ErrorNote error={game.error} />}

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
          bets={bets} winning={playing ? null : result?.number ?? null}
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
          <ScenarioPicker options={uk.roulette.scenarios} value={scenario} onChange={setScenario}>
            {scenario === 'number' && (
              <input
                aria-label={uk.roulette.number} inputMode="numeric" value={forcedNumber} onChange={(e) => setForcedNumber(e.target.value)}
                className="min-h-11 w-20 rounded-md border border-line bg-panel px-3"
              />
            )}
          </ScenarioPicker>
        )}
        <Button className="min-h-14 text-xl" disabled={bets.length === 0 || total > balance || !validForce} onClick={() => void spin()}>
          {uk.spin}
        </Button>
      </fieldset>
    </div>
  );
}
