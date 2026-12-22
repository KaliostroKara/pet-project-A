import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { fill, uk } from '../../content/uk.ts';
import { keys } from '../../hooks/queries.ts';
import { api, type Satellite } from '../../lib/api.ts';
import { assetUrl } from '../../lib/assets.ts';
import { formatChips } from '../../lib/format.ts';
import { isNegative, launchLine, negativeLine } from '../../lib/lobby.ts';
import { once } from '../../lib/once.ts';
import { useMascot } from '../mascot/MascotProvider.tsx';
import { Card, ErrorNote, Loading } from '../ui/index.tsx';

const POLL_MS = 60_000;

export function SatelliteBar({ userId }: { userId: string }) {
  const { say } = useMascot();
  const satellite = useQuery({ queryKey: keys.satellite(userId), queryFn: api.getSatellite, refetchInterval: POLL_MS, refetchOnMount: 'always' });
  const previous = useRef<Satellite>(undefined);
  const { data } = satellite;

  useEffect(() => {
    if (!data) return;
    const launch = launchLine(previous.current, data);
    previous.current = data;
    if (launch) say(launch);
    if (isNegative(data) && once(sessionStorage, userId, 'satellite-negative')) say(negativeLine);
  }, [data, say, userId]);

  const art = assetUrl('ui/satellite_bar');
  const rocket = assetUrl('ui/satellite_rocket');
  return (
    <Card className="flex flex-col gap-2 md:col-span-2">
      <h2 className="flex items-center gap-2 text-xl">
        {rocket ? <img src={rocket} alt="" className="size-8 object-contain" /> : <span aria-hidden>🛰️</span>}
        {uk.satelliteTitle}
      </h2>
      {data ? (
        <>
          {art && <img src={art} alt="" className="max-h-24 w-full object-contain" />}
          <div
            role="progressbar" aria-label={uk.satelliteTitle} aria-valuenow={data.progress_pct} aria-valuemin={0} aria-valuemax={100}
            className="h-5 overflow-hidden rounded-full border border-line bg-ink"
          >
            <div className="h-full bg-flame transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${data.progress_pct}%` }} />
          </div>
          <p className="flex flex-wrap justify-between gap-x-4 text-sm">
            <span>{fill(uk.satellite.progress, { collected: formatChips(data.collected), goal: formatChips(data.goal) })} · {data.progress_pct}%</span>
            <span>{fill(uk.satelliteLaunches, { count: String(data.launches) })}</span>
          </p>
          {isNegative(data) && <p className="font-semibold text-alarm">{uk.satelliteNegative}</p>}
        </>
      ) : satellite.isError ? (
        <ErrorNote error={uk.satellite.failed} onRetry={() => void satellite.refetch()} />
      ) : (
        <Loading />
      )}
    </Card>
  );
}
