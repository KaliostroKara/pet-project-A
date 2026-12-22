import { FunctionsHttpError } from '@supabase/supabase-js';
import * as z from 'zod';
import type { RouletteBet, RouletteForce, RouletteOutcome, SlotForce, SlotRoundOutcome } from '../../supabase/functions/_shared/engine/index.ts';
import { uk } from '../content/uk.ts';
import { supabase } from './supabase.ts';

// Zod's generated validators need eval, which the CSP forbids.
z.config({ jitless: true });

export type ErrorCode = keyof typeof uk.errors;

export class ApiError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }

  /** True when the server may or may not have applied the command. */
  get outcomeUnknown(): boolean {
    return this.code === 'network' || this.code === 'internal';
  }
}

export function errorText(error: unknown): string {
  return uk.errors[error instanceof ApiError ? error.code : 'internal'];
}

const isErrorCode = (value: string): value is ErrorCode => Object.hasOwn(uk.errors, value);

/** Maps a PostgREST failure to a contract code. Status 0 means that no response arrived. */
export function toApiError(status: number, message: string, sqlState?: string): ApiError {
  if (status === 0) return new ApiError('network');
  if (isErrorCode(message)) return new ApiError(message);
  if (status === 401) return new ApiError('unauthorized');
  // Text that Postgres cannot cast to a bigint, uuid or date argument never reaches the function.
  if (sqlState === '22P02' || sqlState === '22003') return new ApiError('invalid_input');
  return new ApiError('internal');
}

/** A request without an answer for this long counts as a lost connection. */
const TIMEOUT_MS = 15_000;

async function inTime<T>(request: PromiseLike<T>): Promise<T> {
  let timer = 0;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = window.setTimeout(() => reject(new ApiError('network')), TIMEOUT_MS);
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError('internal');
  return parsed.data;
}

type Reply = { data: unknown; error: { message: string; code?: string } | null; status: number };

async function read<T>(schema: z.ZodType<T>, request: PromiseLike<Reply>): Promise<T> {
  const { data, error, status } = await inTime(request);
  if (error) throw toApiError(status, error.message, error.code);
  return parse(schema, data);
}

function rpc<T>(schema: z.ZodType<T>, name: string, args: object = {}, columns?: string): Promise<T> {
  const call = supabase.rpc(name, args);
  return read(schema, columns ? call.select(columns) : call);
}

/** Edge Function codes that have another name in the RPC contract. */
const functionCodes: Record<string, ErrorCode> = {
  invalid_request: 'invalid_input',
  force_not_allowed: 'not_test_account',
  weather_unavailable: 'internal',
};

async function invoke<T>(schema: z.ZodType<T>, name: string, body: object): Promise<T> {
  const { data, error } = await inTime(supabase.functions.invoke<unknown>(name, { body }));
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const code = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null)).data?.error ?? '';
    throw toApiError(response.status, functionCodes[code] ?? code);
  }
  if (error) throw new ApiError('network');
  return parse(schema, data);
}

const Whole = z.union([z.int(), z.string().regex(/^-?\d+$/)]);
const Status = z.enum(['pending', 'approved', 'blocked']);
const Role = z.enum(['player', 'admin']);
const nothing = z.unknown().transform(() => undefined);

const Me = z.object({
  id: z.uuid(),
  username: z.string(),
  role: Role,
  status: Status,
  is_test: z.boolean(),
  balance: z.int().nullable(),
  season_net: Whole.nullable(),
  rank: z.int().nullable(),
  lose_streak_slots: z.int().nullable(),
  lose_streak_roulette: z.int().nullable(),
  terms_ok: z.boolean(),
  terms_version_current: z.string(),
  last_bonus_date: z.string().nullable(),
});
export type Me = z.infer<typeof Me>;

const PublicConfig = z.object({
  min_bet: z.int(),
  daily_floor: z.int(),
  cooldown_ms: z.int(),
  deposit_min: z.int(),
  deposit_max: z.int(),
  roulette_max_bets: z.int(),
  terms_version: z.string(),
  terms_date: z.string(),
});
export type PublicConfig = z.infer<typeof PublicConfig>;

const LeaderRow = z.object({
  rank: z.int(),
  username: z.string(),
  net: Whole,
  rounds: Whole,
  balance: z.int(),
  is_me: z.boolean(),
});
export type LeaderRow = z.infer<typeof LeaderRow>;

const AdminUser = z.object({
  id: z.uuid(),
  username: z.string(),
  role: Role,
  status: Status,
  is_test: z.boolean(),
  balance: z.int(),
  created_at: z.string(),
  last_action_at: z.string().nullable(),
  erasure_state: z.enum(['none', 'requested', 'auth_pending']),
});
export type AdminUser = z.infer<typeof AdminUser>;

const Receipt = z.object({ action: z.string(), result: z.record(z.string(), z.unknown()) }).nullable();
export type Receipt = z.infer<typeof Receipt>;
export type ReceiptKind = 'club' | 'game';

const RouletteOutcomeShape = z.looseObject({
  number: z.int().min(0).max(36),
  color: z.enum(['green', 'red', 'black']),
  bets: z.array(z.looseObject({ type: z.string(), amount: z.int(), won: z.boolean(), payout: z.int() })),
  totalBet: z.int(),
  totalPayout: z.int(),
});
const asRoulette = RouletteOutcomeShape.transform((o) => o as unknown as RouletteOutcome);

const Evaluation = z.looseObject({
  lineWins: z.array(z.looseObject({ line: z.int(), symbol: z.string(), count: z.int(), multiplier: z.int(), amount: Whole })),
  win: Whole, winningCells: z.array(z.array(z.boolean())), scatterCount: z.int(), envelopeCount: z.int(),
});
const Grid = z.array(z.array(z.string()).length(3)).length(5);
const SlotOutcomeShape = z.looseObject({
  rulesVersion: z.literal('slots-2.0'),
  bet: z.int(), initialGrid: Grid,
  bus: z.object({ reel: z.int() }).nullable(),
  blackout: z.looseObject({ before: Evaluation }).nullable(),
  base: Evaluation.extend({ grid: Grid }),
  lendLease: z.object({ multiplier: z.int(), before: Whole, after: Whole }).nullable(),
  baseWin: Whole,
  envelopes: z.object({ count: z.int(), betMultiplier: z.int(), amount: Whole }).nullable(),
  freeSpins: z.object({
    awarded: z.int(), win: Whole,
    spins: z.array(z.looseObject({ grid: Grid, sticky: z.array(z.array(z.boolean())), evaluation: Evaluation })),
  }).nullable(),
  rawTotal: Whole, confiscated: Whole, totalPayout: z.int(),
});
const asSlots = SlotOutcomeShape.transform((o) => o as unknown as SlotRoundOutcome);

export type PlayRequest =
  | { game: 'roulette'; bets: RouletteBet[]; force?: RouletteForce }
  | { game: 'slots'; bet: number; force?: SlotForce };

const played = {
  roundId: z.uuid(),
  balanceBefore: z.int().nullable(),
  balance: z.int(),
  loseStreak: z.int(),
  events: z.array(z.string()),
  replayed: z.boolean(),
};
const PlayResponse = z.discriminatedUnion('game', [
  z.object({ ...played, game: z.literal('roulette'), outcome: asRoulette }),
  z.object({ ...played, game: z.literal('slots'), outcome: asSlots }),
]);
export type PlayResponse = z.infer<typeof PlayResponse>;

const Round = z.object({
  id: z.uuid(), game: z.enum(['slots', 'roulette']), bet: z.int(), payout: z.int(),
  outcome: z.record(z.string(), z.unknown()), created_at: z.string(),
});
export type Round = z.infer<typeof Round>;

const LedgerEntry = z.object({
  id: z.int(),
  type: z.enum(['bet', 'win', 'daily_bonus', 'admin_credit', 'admin_debit', 'deposit', 'withdraw', 'admin_reset', 'season_reset']),
  amount: z.int(), balance_after: z.int(), created_at: z.string(),
});
export type LedgerEntry = z.infer<typeof LedgerEntry>;

const Satellite = z.object({
  season_id: z.int(), take: Whole, collected: Whole, goal: Whole, launches: Whole, progress_pct: z.int().min(0).max(100),
});
export type Satellite = z.infer<typeof Satellite>;

const Deposit = z.object({
  id: z.uuid(), amount: z.int(), status: z.enum(['pending', 'approved', 'rejected']), comment: z.string().nullable(), created_at: z.string(),
});
export type Deposit = z.infer<typeof Deposit>;
const AdminDeposit = Deposit.extend({ user_id: z.uuid(), username: z.string(), reviewed_at: z.string().nullable() });
export type AdminDeposit = z.infer<typeof AdminDeposit>;

const Reading = z.object({ temperature: z.number(), code: z.int(), time: z.string(), stale: z.boolean().optional() });
const Weather = z.object({ here: Reading, villa: Reading });
export type Weather = z.infer<typeof Weather>;

const Phrase = z.object({
  id: z.uuid(), source_no: z.int().nullable(), mascot: z.enum(['taras', 'major']), situation: z.string(), text: z.string(),
});
export type Phrase = z.infer<typeof Phrase>;

const TestCredentials = z.object({ userId: z.uuid(), email: z.string(), password: z.string() });
export type TestCredentials = z.infer<typeof TestCredentials>;

export const api = {
  getMe: () => rpc(Me, 'get_me'),
  getPublicConfig: () => rpc(PublicConfig, 'get_public_config'),
  checkUsername: (username: string) =>
    rpc(z.enum(['ok', 'invalid', 'taken']), 'check_username', { p_username: username }),
  acceptTerms: (version: string) =>
    rpc(z.object({ terms_ok: z.literal(true) }), 'accept_terms', {
      p_version: version,
      p_age_confirmed: true,
      p_accepted_terms: true,
      p_read_privacy: true,
      p_acknowledged_satire: true,
    }),
  claimDailyBonus: () => rpc(z.object({ credited: z.int(), balance: z.int() }), 'claim_daily_bonus'),
  // net and rounds are read as text because a JSON number loses digits above 2^53 − 1.
  getLeaderboard: (limit: number) =>
    rpc(z.array(LeaderRow), 'get_leaderboard', { p_limit: limit },
      'rank,username,net::text,rounds::text,balance,is_me'),
  getSatellite: () => rpc(Satellite, 'get_satellite'),
  requestDeposit: (amount: number, requestId: string) =>
    rpc(nothing, 'request_deposit', { p_amount: amount, p_request_id: requestId }),
  withdraw: (amount: number, requestId: string) =>
    rpc(nothing, 'withdraw', { p_amount: amount, p_request_id: requestId }),
  getClubReceipt: (requestId: string, kind: ReceiptKind, resolve: boolean) =>
    rpc(Receipt, 'get_club_receipt', { p_request_id: requestId, p_kind: kind, p_resolve: resolve }),

  adminListUsers: (status: AdminUser['status'] | null) =>
    rpc(z.array(AdminUser), 'admin_list_users', { p_status: status }),
  adminSetStatus: (user: string, status: AdminUser['status']) =>
    rpc(nothing, 'admin_set_status', { p_user: user, p_status: status }),
  adminSetTest: (user: string, isTest: boolean) =>
    rpc(nothing, 'admin_set_test', { p_user: user, p_is_test: isTest }),
  adminAdjustBalance: (user: string, amount: number, comment: string, requestId: string) =>
    rpc(z.object({ balance: z.int() }), 'admin_adjust_balance', {
      p_user: user, p_amount: amount, p_comment: comment, p_request_id: requestId,
    }),
  adminListDeposits: (status: Deposit['status'] | null) =>
    rpc(z.array(AdminDeposit), 'admin_list_deposits', { p_status: status }),
  adminReviewDeposit: (id: string, approve: boolean, comment: string, requestId: string) =>
    rpc(z.object({ status: Deposit.shape.status }), 'admin_review_deposit', {
      p_id: id, p_approve: approve, p_request_id: requestId, p_comment: comment || null,
    }),

  play: (request: PlayRequest, requestId: string) => invoke(PlayResponse, 'play', { ...request, requestId }),
  /** Newest rounds of this user. Admins can read every row, so the owner is always named. */
  getRounds: (userId: string, limit: number, game?: Round['game']) => {
    const rows = supabase.from('game_rounds').select('id,game,bet,payout,outcome,created_at').eq('user_id', userId);
    return read(z.array(Round), (game ? rows.eq('game', game) : rows).order('created_at', { ascending: false }).limit(limit));
  },
  getLedger: (userId: string, limit: number) =>
    read(z.array(LedgerEntry), supabase.from('ledger').select('id,type,amount,balance_after,created_at')
      .eq('user_id', userId).order('id', { ascending: false }).limit(limit)),
  getDeposits: (userId: string) =>
    read(z.array(Deposit), supabase.from('deposit_requests').select('id,amount,status,comment,created_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(20)),
  getWeather: (at: { lat: number; lon: number }) => invoke(Weather, 'weather', at),
  getPhrases: () =>
    read(z.array(Phrase), supabase.from('mascot_phrases').select('id,source_no,mascot,situation,text').eq('active', true)),

  createTestUser: (username: string) =>
    invoke(TestCredentials, 'admin-users', { action: 'create_test_user', username }),
};

/** Outcome of a stored roulette round, or null when the row holds something else. */
export const readRoulette = (outcome: unknown): RouletteOutcome | null => asRoulette.safeParse(outcome).data ?? null;

/** Outcome of a stored slot round, or null when the row holds something else. */
export const readSlots = (outcome: unknown): SlotRoundOutcome | null => asSlots.safeParse(outcome).data ?? null;
