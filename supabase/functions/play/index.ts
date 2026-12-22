import { z } from 'npm:zod@4.6.7';
import {
  cryptoRng, forceRoulette, maxRoulettePayout, playRoulette, rouletteEvents, validateRouletteBets,
  type RouletteBet, type RouletteForce, type RouletteOutcome,
} from '../_shared/engine/index.ts';
import { getUser, json, serviceClient, servePost } from '../_shared/http.ts';

const RouletteForceSchema = z.union([
  z.enum(['zero', 'win', 'loss']),
  z.strictObject({ number: z.int().min(0).max(36) }),
]);
const RouletteRequest = z.strictObject({
  game: z.literal('roulette'),
  bets: z.array(z.unknown()),
  requestId: z.uuid(),
  pocket: z.literal('club').default('club'),
  force: RouletteForceSchema.optional(),
});

/** The player's request in the one form that is stored and compared. */
interface Intent {
  game: 'roulette';
  pocket: 'club';
  bets: RouletteBet[];
  force?: RouletteForce;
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

  // Structure first, without limits an admin may have changed since the original request.
  const parsed = RouletteRequest.safeParse(body);
  if (!parsed.success) throw invalidRequest();
  const { requestId, game, pocket, force } = parsed.data;
  const shape = validateRouletteBets(parsed.data.bets, { minBet: 1, maxBets: Number.MAX_SAFE_INTEGER });
  if (!shape.ok) throw invalidRequest();
  const intent: Intent = { game, pocket, bets: shape.bets, ...(force === undefined ? {} : { force }) };

  const settle = async (bet: number, payout: number, outcome: unknown, replayOnly: boolean): Promise<Settlement> => {
    const { data, error } = await db.rpc('wallet_settle_round', {
      p_user_id: userId, p_game: game, p_request_id: requestId, p_bet: bet, p_payout: payout,
      p_outcome: outcome, p_request_payload: intent, p_replay_only: replayOnly,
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
    roundId: s.round_id, game, outcome: s.outcome, balanceBefore: s.balance_before, balance: s.balance_after,
    loseStreak: s.lose_streak, events, replayed: s.replayed,
  });

  const earlier = await replay();
  if (earlier) return earlier;

  let outcome: RouletteOutcome;
  try {
    const limits = validateRouletteBets(intent.bets, { minBet: config.min_bet, maxBets: config.roulette_max_bets });
    if (!limits.ok) throw invalidRequest();
    const elapsed = profile.last_action_at ? Date.now() - Date.parse(profile.last_action_at) : Infinity;
    if (elapsed < config.cooldown_ms - CLOCK_MARGIN_MS) throw new Refusal(429, 'too_fast');
    if (limits.totalBet > profile.balance) throw new Refusal(409, 'insufficient_funds');
    const highest = BigInt(profile.balance) - BigInt(limits.totalBet) + maxRoulettePayout(intent.bets);
    if (highest > BigInt(Number.MAX_SAFE_INTEGER)) throw invalidRequest();
    outcome = draw(intent);
  } catch (e) {
    // The same request may have settled meanwhile. Its result wins over a rejection of this copy.
    const settled = e instanceof Refusal ? await replay() : null;
    if (settled) return settled;
    throw e;
  }

  const s = await settle(outcome.totalBet, outcome.totalPayout, outcome, false);
  if (s.replayed || s.balance_before === null) return respond(s, []);
  return respond(s, rouletteEvents(outcome, {
    balanceBefore: s.balance_before, balanceAfter: s.balance_after, loseStreak: s.lose_streak,
  }));
}

function draw(intent: Intent): RouletteOutcome {
  if (intent.force === undefined) return playRoulette(intent.bets, cryptoRng());
  try {
    return forceRoulette(intent.force, intent.bets, cryptoRng());
  } catch (e) {
    if (e instanceof Error && e.message === 'force_failed') throw new Refusal(422, 'force_failed');
    throw e;
  }
}
