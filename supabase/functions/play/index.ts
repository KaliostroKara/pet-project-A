import { z } from 'npm:zod@4.6.7';
import {
  cryptoRng, forceRoulette, forceSlots, maxRoulettePayout, maxSlotPayout, playRoulette, playSlots, rouletteEvents, slotEvents,
  SLOTS_RULES_VERSION, validateRouletteBets, validateSlotBet,
  type EventContext, type RouletteBet, type RouletteForce, type SlotForce,
} from '../_shared/engine/index.ts';
import { getUser, json, serviceClient, servePost } from '../_shared/http.ts';

const common = { requestId: z.uuid(), pocket: z.literal('club').default('club') };
const RouletteForceSchema = z.union([
  z.enum(['zero', 'win', 'loss']),
  z.strictObject({ number: z.int().min(0).max(36) }),
]);
const SlotForceSchema = z.enum(['mega_win', 'big_win', 'freespins', 'envelopes', 'bus', 'blackout', 'lend_lease', 'loss']);
const Request = z.discriminatedUnion('game', [
  z.strictObject({ ...common, game: z.literal('roulette'), bets: z.array(z.unknown()), force: RouletteForceSchema.optional() }),
  z.strictObject({ ...common, game: z.literal('slots'), bet: z.unknown(), force: SlotForceSchema.optional() }),
]);

/** Draws of a forced slot round are limited by the CPU time of one call (SPEC 6.5). */
const FORCE_TRIES = 20_000;

/** The player's request in the one form that is stored and compared. */
type Intent =
  | { game: 'roulette'; pocket: 'club'; bets: RouletteBet[]; force?: RouletteForce }
  | { game: 'slots'; pocket: 'club'; bet: number; force?: SlotForce };

interface Drawn { bet: number; payout: number; outcome: unknown; events: (context: EventContext) => string[] }

/** What the shared settlement flow needs to know about one game. */
interface Game {
  intent: Intent;
  stake: number;
  /** The most this request can win. */
  highest: bigint;
  /** Limits an admin may change. A repeated request is not checked against them. */
  allowed: (limits: Limits) => boolean;
  draw: () => Drawn;
}

interface Limits { min_bet: number; cooldown_ms: number; roulette_max_bets: number; terms_version: string; terms_date: string }
interface Profile {
  status: string; is_test: boolean; erasure_state: string; balance: number; last_action_at: string | null;
  terms_version: string | null; accepted_terms_date: string | null; terms_accepted_at: string | null; age_confirmed_at: string | null;
}
interface StoredRound { bet: number; payout: number; outcome: unknown }
interface Settlement {
  replayed: boolean; round_id: string; outcome: unknown;
  balance_before: number | null; balance_after: number; lose_streak: number;
}

/** A refusal with the status and code of SPEC 7.1. */
class Refusal extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

const invalidRequest = () => new Refusal(400, 'invalid_request');

function settlementRefusal(message: string, replayOnly: boolean): Refusal | null {
  switch (message) {
    case 'invalid_input': return invalidRequest();
    case 'not_approved': case 'erasure_pending': return new Refusal(403, 'not_approved');
    case 'terms_required': return new Refusal(403, 'terms_required');
    case 'not_test_account': return new Refusal(403, 'force_not_allowed');
    case 'insufficient_funds': return new Refusal(409, 'insufficient_funds');
    case 'request_conflict': return new Refusal(409, 'request_conflict');
    case 'too_fast': return new Refusal(429, 'too_fast');
    // A replay whose round vanished in a QA reset, otherwise a missing profile.
    case 'not_found': return replayOnly ? new Refusal(409, 'request_conflict') : new Refusal(403, 'not_approved');
    default: return null;
  }
}

/** Early rejection uses this server's clock. The margin leaves borderline cases to the database. */
const CLOCK_MARGIN_MS = 250;

servePost('play', async (req) => {
  const user = await getUser(req);
  if (!user) return json(req, 401, { error: 'unauthorized' });
  try {
    return json(req, 200, await play(user.id, await req.json().catch(() => null)));
  } catch (e) {
    if (e instanceof Refusal) return json(req, e.status, { error: e.message });
    throw e;
  }
});

async function play(userId: string, body: unknown) {
  const db = serviceClient();
  const [profileResult, configResult] = await Promise.all([
    db.from('profiles').select('*').eq('id', userId).maybeSingle<Profile>(),
    db.from('game_config').select('*').eq('id', 1).single<Limits>(),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (configResult.error) throw configResult.error;
  const profile = profileResult.data;
  const config = configResult.data;

  if (!profile || profile.status !== 'approved' || profile.erasure_state !== 'none') throw new Refusal(403, 'not_approved');
  if (profile.terms_version !== config.terms_version || profile.accepted_terms_date !== config.terms_date
    || !profile.terms_accepted_at || !profile.age_confirmed_at) throw new Refusal(403, 'terms_required');
  if (typeof body === 'object' && body !== null && 'force' in body && !profile.is_test) {
    throw new Refusal(403, 'force_not_allowed');
  }

  const parsed = Request.safeParse(body);
  if (!parsed.success) throw invalidRequest();
  const { requestId } = parsed.data;
  const game = prepare(parsed.data);

  const settle = async (bet: number, payout: number, outcome: unknown, replayOnly: boolean): Promise<Settlement> => {
    const { data, error } = await db.rpc('wallet_settle_round', {
      p_user_id: userId, p_game: game.intent.game, p_request_id: requestId, p_bet: bet, p_payout: payout,
      p_outcome: outcome, p_request_payload: game.intent, p_replay_only: replayOnly,
    });
    if (error) throw settlementRefusal(error.message, replayOnly) ?? error;
    return data as Settlement;
  };
  const replay = async () => {
    const { data, error } = await db.from('game_rounds').select('bet, payout, outcome')
      .eq('user_id', userId).eq('request_id', requestId).maybeSingle<StoredRound>();
    if (error) throw error;
    return data ? respond(await settle(data.bet, data.payout, data.outcome, true), []) : null;
  };
  const respond = (s: Settlement, events: string[]) => ({
    roundId: s.round_id, game: game.intent.game, outcome: s.outcome, balanceBefore: s.balance_before, balance: s.balance_after,
    loseStreak: s.lose_streak, events, replayed: s.replayed,
  });

  const earlier = await replay();
  if (earlier) return earlier;

  let drawn: Drawn;
  try {
    if (!game.allowed(config)) throw invalidRequest();
    const elapsed = profile.last_action_at ? Date.now() - Date.parse(profile.last_action_at) : Infinity;
    if (elapsed < config.cooldown_ms - CLOCK_MARGIN_MS) throw new Refusal(429, 'too_fast');
    if (game.stake > profile.balance) throw new Refusal(409, 'insufficient_funds');
    if (BigInt(profile.balance) - BigInt(game.stake) + game.highest > BigInt(Number.MAX_SAFE_INTEGER)) throw invalidRequest();
    drawn = drawOrRefuse(game);
  } catch (e) {
    // The same request may have settled meanwhile. Its result wins over a rejection of this copy.
    const settled = e instanceof Refusal ? await replay() : null;
    if (settled) return settled;
    throw e;
  }

  const s = await settle(drawn.bet, drawn.payout, drawn.outcome, false);
  if (s.replayed || s.balance_before === null) return respond(s, []);
  return respond(s, drawn.events({ balanceBefore: s.balance_before, balanceAfter: s.balance_after, loseStreak: s.lose_streak }));
}

/** Checks the structure without mutable limits and brings the request to its canonical form. */
function prepare(request: z.infer<typeof Request>): Game {
  if (request.game === 'roulette') {
    const { game, pocket, force } = request;
    const shape = validateRouletteBets(request.bets, { minBet: 1, maxBets: Number.MAX_SAFE_INTEGER });
    if (!shape.ok) throw invalidRequest();
    const { bets, totalBet } = shape;
    return {
      intent: { game, pocket, bets, ...(force === undefined ? {} : { force }) },
      stake: totalBet,
      highest: maxRoulettePayout(bets),
      allowed: (limits) => validateRouletteBets(bets, { minBet: limits.min_bet, maxBets: limits.roulette_max_bets }).ok,
      draw: () => {
        const outcome = force === undefined ? playRoulette(bets, cryptoRng()) : forceRoulette(force, bets, cryptoRng());
        return { bet: outcome.totalBet, payout: outcome.totalPayout, outcome, events: (c) => rouletteEvents(outcome, c) };
      },
    };
  }

  const { game, pocket, force } = request;
  const stake = validateSlotBet(request.bet);
  if (!stake.ok) throw invalidRequest();
  const { bet } = stake;
  return {
    intent: { game, pocket, bet, ...(force === undefined ? {} : { force }) },
    stake: bet,
    highest: maxSlotPayout(bet),
    allowed: (limits) => bet >= limits.min_bet,
    draw: () => {
      const outcome = force === undefined ? playSlots(bet, cryptoRng()) : forceSlots(force, bet, cryptoRng(), FORCE_TRIES);
      if (outcome.rulesVersion !== SLOTS_RULES_VERSION || BigInt(outcome.totalPayout) > maxSlotPayout(bet)) {
        throw new Error('inconsistent slot outcome');
      }
      return { bet, payout: outcome.totalPayout, outcome, events: (c) => slotEvents(outcome, c) };
    },
  };
}

function drawOrRefuse(game: Game): Drawn {
  try {
    return game.draw();
  } catch (e) {
    if (e instanceof Error && e.message === 'force_failed') throw new Refusal(422, 'force_failed');
    throw e;
  }
}
