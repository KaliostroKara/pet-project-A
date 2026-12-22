import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { uk } from '../../content/uk.ts';
import { keys } from '../../hooks/queries.ts';
import { usePlace } from '../../hooks/usePlace.ts';
import { api, type Weather } from '../../lib/api.ts';
import { once } from '../../lib/once.ts';
import { formatDegrees, skyOf, weatherLine, type Sky } from '../../lib/weather.ts';
import { useMascot } from '../mascot/MascotProvider.tsx';
import { Card } from '../ui/index.tsx';

const REFRESH_MS = 30 * 60_000;
const icons: Record<Sky, string> = {
  clear: '☀️', cloud: '☁️', fog: '🌫️', rain: '🌧️', snow: '❄️', shower: '🌦️', thunder: '⛈️', unknown: '🌡️',
};

function Reading({ label, reading }: { label: string; reading: Weather['here'] }) {
  const sky = skyOf(reading.code);
  return (
    <div className="min-w-0 flex-1">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="flex items-center gap-2 font-heading text-2xl">
        <span role="img" aria-label={uk.weather.sky[sky]}>{icons[sky]}</span>
        {formatDegrees(reading.temperature)}°
      </dd>
    </div>
  );
}

export function WeatherWidget({ userId }: { userId: string }) {
  const { say } = useMascot();
  const place = usePlace();
  const weather = useQuery({
    queryKey: [...keys.weather(userId), place],
    queryFn: () => api.getWeather({ lat: place!.lat, lon: place!.lon }),
    enabled: place !== null,
    refetchInterval: REFRESH_MS,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { data, isError } = weather;
  const source = place?.source;

  useEffect(() => {
    // While the permission prompt is open, nothing is known about the player's place yet.
    if ((!data && !isError) || source === 'waiting') return;
    if (once(sessionStorage, userId, 'weather')) say(weatherLine(data ?? null, source === 'denied'));
  }, [data, isError, source, say, userId]);

  return (
    <Card className="flex flex-col gap-2 md:col-span-2">
      <h2 className="text-xl">{uk.weather.title}</h2>
      {data ? (
        <dl className="flex gap-4">
          <Reading label={source === 'player' ? uk.weather.here : uk.weather.kyiv} reading={data.here} />
          <Reading label={uk.weather.villa} reading={data.villa} />
        </dl>
      ) : (
        <p role="status" className="text-muted">{isError ? uk.weather.unavailable : uk.weather.loading}</p>
      )}
      <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted">
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4">{uk.weather.credit}</a>
        {(data?.here.stale || data?.villa.stale) && <span>{uk.weather.stale}</span>}
      </p>
    </Card>
  );
}
