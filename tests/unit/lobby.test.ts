import { beforeEach, describe, expect, it } from 'vitest';
import type { Deposit, LeaderRow, Satellite } from '../../src/lib/api.ts';
import { newlyReviewed } from '../../src/lib/deposits.ts';
import { greeting, isNegative, launchLine, leaderLine, tierOf } from '../../src/lib/lobby.ts';
import { endSession, once } from '../../src/lib/once.ts';
import { formatDegrees, skyOf, weatherLine } from '../../src/lib/weather.ts';

/** «name:rank:rounds», with `me` marking the player. */
const board = (...rows: string[]): LeaderRow[] => rows.map((row) => {
  const [username, rank, rounds = '1'] = row.split(':') as [string, string, string?];
  return { username, rank: Number(rank), net: 0, rounds, balance: 0, is_me: username === 'me' };
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('ranking tiers', () => {
  it('names a last place only below the top three ranks of more than three players', () => {
    const six = board('a:1', 'b:2', 'c:3', 'd:4', 'e:5', 'f:5');
    expect([1, 2, 3, 4, 5].map((rank) => tierOf(rank, six))).toEqual(['rank1', 'top3', 'top3', 'mid', 'last']);
    expect(tierOf(3, board('a:1', 'b:2', 'c:3', 'd:3'))).toBe('top3');
    expect(tierOf(1, board('a:1', 'b:1', 'c:1', 'd:1'))).toBe('rank1');
    expect(greeting(5, six)).toMatchObject({ mascot: 'any', situation: 'lobby_last', values: { rank: '5' } });
  });
});

describe('leader change', () => {
  it('speaks only when a new name reaches first place', () => {
    const before = board('a:1', 'me:2');
    expect(leaderLine([], before)).toBeNull();
    expect(leaderLine(before, before)).toBeNull();
    expect(leaderLine(before, board('me:1', 'a:2'))).toMatchObject({ situation: 'leader_change', rankFell: false, values: { leader: 'me', rank: '1' } });
    expect(leaderLine(board('me:1', 'a:2'), board('a:1', 'me:2'))).toMatchObject({ rankFell: true, values: { leader: 'a', rank: '2' } });
  });

  it('ignores the order of an unchanged tie and a leader who drops out of it', () => {
    expect(leaderLine(board('a:1', 'b:1'), board('b:1', 'a:1'))).toBeNull();
    expect(leaderLine(board('a:1', 'b:1'), board('b:1', 'a:2'))).toBeNull();
  });

  it('starts over in a new season and leaves out the rank of a test account', () => {
    expect(leaderLine(board('a:1:9', 'b:2:4'), board('b:1:0', 'a:1:0'))).toBeNull();
    expect(leaderLine(board('a:1'), board('b:1', 'a:2'))!.values).toEqual({ leader: 'b' });
  });
});

describe('satellite notices (A24, A35)', () => {
  const at = (take: number, over: Partial<Satellite> = {}): Satellite => {
    const goal = Number(over.goal ?? 100_000);
    return { season_id: 1, take, collected: 0, goal, launches: Math.floor(Math.max(take, 0) / goal), progress_pct: 0, ...over };
  };

  it('announces each increase once and never a new baseline', () => {
    const polls = [at(99_999), at(100_000), at(99_999), at(200_000), at(200_000), at(200_000, { goal: 50_000 }), at(400_000, { season_id: 2 })];
    expect(polls.map((now, i) => launchLine(polls[i - 1], now)?.values?.count ?? null)).toEqual([null, '1', null, '2', null, null, null]);
  });

  it('reads takes of any size', () => {
    expect([-5_000, 0, '-90071992547409930'].map((take) => isNegative({ ...at(0), take }))).toEqual([true, false, true]);
  });
});

describe('weather comment', () => {
  const at = (here: number, code: number, villa = 19) => ({ here: { temperature: here, code, time: '' }, villa: { temperature: villa, code: 0, time: '' } });
  it.each([
    ['weather_snow', -3.2, 71], ['weather_snow', 2, 86], ['weather_rain', 5, 51], ['weather_rain', 25, 82], ['weather_warmer_home', 19.4, 0],
    ['weather_cold', -0.6, 3], ['weather_diff', -0.4, 3], ['weather_diff', 10, 95],
  ])('chooses %s for %d° and code %i', (situation, here, code) => {
    expect(weatherLine(at(here, code), false).situation).toBe(situation);
  });

  it('puts missing data first and a refused location second', () => {
    expect(weatherLine(null, true).situation).toBe('weather_error');
    expect(weatherLine(at(-3, 71), true).situation).toBe('weather_no_geo');
  });

  it('uses the displayed whole degrees', () => {
    expect(weatherLine(at(-3.2, 0, 18.6), false).values).toEqual({ here: '−3', there: '19', diff: '22' });
    expect([-0.4, 0.4, -1.5, 2.5].map(formatDegrees)).toEqual(['0', '0', '−1', '3']);
  });

  it('maps every code group to an icon', () => {
    expect([0, 2, 48, 61, 77, 81, 95, 99, 40, 90].map(skyOf))
      .toEqual(['clear', 'cloud', 'fog', 'rain', 'snow', 'shower', 'thunder', 'thunder', 'unknown', 'unknown']);
  });
});

describe('memory of the device', () => {
  it('announces a review once', () => {
    const deposit = (id: string, status: Deposit['status']): Deposit => ({ id, status, amount: 1, comment: null, created_at: '' });
    expect(newlyReviewed('u', [deposit('old', 'approved')])).toEqual([]);
    expect(newlyReviewed('u', [deposit('new', 'pending'), deposit('old', 'approved')])).toEqual([]);
    expect(newlyReviewed('other', [deposit('new', 'approved')])).toEqual([]);
    expect(newlyReviewed('u', [deposit('new', 'rejected'), deposit('old', 'approved')]).map((d) => d.id)).toEqual(['new']);
    expect(newlyReviewed('u', [deposit('new', 'rejected')])).toEqual([]);
  });

  it('counts once per account and session', () => {
    expect([once(sessionStorage, 'a', 'x'), once(sessionStorage, 'a', 'x'), once(sessionStorage, 'b', 'x')]).toEqual([true, false, true]);
    endSession('a');
    expect([once(sessionStorage, 'a', 'x'), once(sessionStorage, 'b', 'x')]).toEqual([true, false]);
  });
});
