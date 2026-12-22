import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { slotConfig, windowOf, type SlotForce, type SlotRoundOutcome } from '../../../supabase/functions/_shared/engine/index.ts';
import { Backdrop } from '../../components/Backdrop.tsx';
import { BalanceLine } from '../../components/BalanceLine.tsx';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { useMascot } from '../../components/mascot/MascotProvider.tsx';
import { RoundSummary } from '../../components/RoundSummary.tsx';
import { ScenarioPicker } from '../../components/ScenarioPicker.tsx';
import { Button, Card, ErrorNote, Loading } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys, useMe, usePublicConfig } from '../../hooks/queries.ts';
import { useGame, type Settled } from '../../hooks/useGame.ts';
import { api, readSlots, type Me, type PlayResponse, type PublicConfig } from '../../lib/api.ts';
import { formatChips } from '../../lib/format.ts';
import { islandLine, slotLine } from '../../lib/reactions.ts';
import { betSteps, higherBet, largestBet, lowerBet } from './playback.ts';
import { Playback } from './Playback.tsx';
import { Reels } from './Reels.tsx';
import { SlotParts } from './SlotParts.tsx';

type SlotPlay = Extract<PlayResponse, { game: 'slots' }>;
const RESTING = windowOf(slotConfig.baseStrips, [0, 0, 0, 0, 0]);

export function Slots() {
  const { data: me } = useMe();
  const config = usePublicConfig();
  if (config.isError && !config.data) return <ErrorNote error={config.error} onRetry={() => void config.refetch()} />;
  if (!me || me.balance === null || !config.data) return <Loading page />;
  return <Game me={me} liveBalance={me.balance} config={config.data} />;
}

function Game({ me, liveBalance, config }: { me: Me; liveBalance: number; config: PublicConfig }) {
  const mascot = useMascot();
  const game = useGame(me, liveBalance);
  const stage = useRef<HTMLDivElement>(null);
  const steps = betSteps(config.min_bet);
  const [chosen, setBet] = useState(100);
  const bet = Math.max(chosen, steps[0]!);
  const [scenario, setScenario] = useState<SlotForce | ''>('');
  const [running, setRunning] = useState<SlotPlay | null>(null);
  const [result, setResult] = useState<SlotRoundOutcome | null>(null);

  const recent = useQuery({
    queryKey: [...keys.rounds(me.id), 'slots', 1], queryFn: () => api.getRounds(me.id, 1, 'slots'),
    refetchOnWindowFocus: false, // a refresh during the playback would give the result away
  });
  const saved = readSlots(recent.data?.[0]?.outcome);
  const shown = result ?? saved;

  const { balance, playing, locked, finish } = game;
  const top = largestBet(balance);

  const show = async (settled: Settled | null) => {
    if (!settled) return;
    if (settled.fresh && settled.response.game === 'slots') return setRunning(settled.response);
    // A saved result appears at once: no playback and no mascot.
    if (!settled.fresh) setResult(readSlots(settled.outcome));
    await finish();
  };

  const spin = async () => {
    stage.current?.scrollIntoView({ block: 'start' });
    setResult(null);
    setScenario('');
    await show(await game.start({ game: 'slots', bet, ...(scenario === '' ? {} : { force: scenario }) }));
  };

  const reveal = () => {
    if (!running) return;
    const { outcome, events, loseStreak } = running;
    setRunning(null);
    setResult(outcome);
    void finish();
    mascot.react(events, (event) => slotLine(event, outcome, loseStreak));
    if (outcome.freeSpins) mascot.say(islandLine(outcome.freeSpins.win));
  };

  return (
    <div className="flex flex-col gap-4">
      <Backdrop tall="bg_slots" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl">{uk.slotsName}</h1>
        <BalanceLine balance={balance} isTest={me.is_test} />
      </div>

      <div ref={stage} className="mx-auto w-full max-w-xl scroll-mt-20">
        {running ? <Playback key={running.roundId} outcome={running.outcome} onDone={reveal} /> : (
          <Reels
            grid={shown?.base.grid ?? RESTING} stopped={() => !playing} dark={false} sticky={null} island={false}
            lit={!playing && result ? result.base.winningCells : null}
          />
        )}
      </div>

      <CommandStatus phase={game.phase} onCheck={() => void game.check().then(show)} />
      {game.error !== undefined && <ErrorNote error={game.error} />}

      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" className="min-w-11" aria-label={uk.slots.less} disabled={bet <= steps[0]!} onClick={() => setBet(lowerBet(bet, config.min_bet))}>−</Button>
          <p className="min-w-20 text-center">
            <span className="block text-sm text-muted">{uk.slots.bet}</span>
            <strong data-testid="bet" className="font-heading text-2xl">{formatChips(bet)}</strong>
          </p>
          <Button variant="secondary" className="min-w-11" aria-label={uk.slots.more} disabled={bet >= steps.at(-1)!} onClick={() => setBet(higherBet(bet, config.min_bet))}>+</Button>
          <Button variant="secondary" className="whitespace-nowrap" disabled={top < steps[0]!} onClick={() => setBet(top)}>{uk.maxBet}</Button>
        </div>
        {bet > balance && <p className="text-center text-alarm">{uk.errors.insufficient_funds}</p>}
        <Button className="min-h-14 text-xl" disabled={bet > balance} onClick={() => void spin()}>{uk.spin}</Button>
        {me.is_test && <ScenarioPicker options={uk.slots.scenarios} value={scenario} onChange={setScenario} />}
      </fieldset>

      <Card className="min-h-32">
        <div role="status" className="flex flex-col gap-3">
          {playing ? <p className="font-heading text-xl">{uk.game.spinning}</p> : shown && (
            <>
              <h2 className="text-sm text-muted">{result ? uk.game.result : uk.game.last}</h2>
              <RoundSummary stake={shown.bet} payout={shown.totalPayout} />
              <SlotParts outcome={shown} />
            </>
          )}
        </div>
        {recent.isError && !recent.data && <ErrorNote error={recent.error} onRetry={() => void recent.refetch()} />}
      </Card>
    </div>
  );
}
