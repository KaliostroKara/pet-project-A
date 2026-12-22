import { uk } from '../content/uk.ts';
import type { LeaderRow } from '../lib/api.ts';
import { formatChips, formatSigned } from '../lib/format.ts';
import { tierOf, type Tier } from '../lib/lobby.ts';

const titles: Record<Tier, string> = { rank1: uk.rankTitle1, top3: uk.rankTitleTop3, mid: uk.rankTitleMid, last: uk.rankTitleLast };

/** The first `limit` places. Titles depend on the whole ranking, so all rows are always given. */
export function LeaderRows({ rows, limit = rows.length, withTitles = false }: { rows: LeaderRow[]; limit?: number; withTitles?: boolean }) {
  if (rows.length === 0) return <p className="text-muted">{uk.lobby.empty}</p>;
  return (
    <ol>
      {rows.slice(0, limit).map((r) => (
        <li key={r.username} className={`flex items-center gap-3 border-b border-line py-2 last:border-0 ${r.is_me ? 'text-flame' : ''}`}>
          <span className="w-8 shrink-0 text-right font-heading text-xl">{r.rank}</span>
          <span className="min-w-0 grow">
            <span className="block truncate">{r.username}{r.is_me && ` (${uk.common.you})`}</span>
            {withTitles && <span className="block text-sm text-muted">{titles[tierOf(r.rank, rows)]}</span>}
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-semibold">{formatSigned(r.net)}</span>
            <span className="block text-sm text-muted">{formatChips(r.balance)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
