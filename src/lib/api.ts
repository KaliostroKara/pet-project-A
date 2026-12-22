import { FunctionsHttpError } from '@supabase/supabase-js';
import * as z from 'zod';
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

async function rpc<T>(schema: z.ZodType<T>, name: string, args: object = {}, columns?: string): Promise<T> {
  const call = supabase.rpc(name, args);
  const { data, error, status } = await (columns ? call.select(columns) : call);
  if (error) throw toApiError(status, error.message, error.code);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError('internal');
  return parsed.data;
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

  async createTestUser(username: string): Promise<TestCredentials | 'username_taken'> {
    const { data, error } = await supabase.functions.invoke('admin-users', {
      body: { action: 'create_test_user', username },
    });
    if (error instanceof FunctionsHttpError) {
      const response = error.context as Response;
      const body: unknown = await response.json().catch(() => null);
      const code = z.object({ error: z.string() }).safeParse(body).data?.error ?? '';
      if (code === 'username_taken') return code;
      throw toApiError(response.status, code === 'invalid_request' ? 'invalid_input' : code);
    }
    if (error) throw new ApiError('network');
    return TestCredentials.parse(data);
  },
};
