import type { Weather } from './api.ts';
import type { Line } from './reactions.ts';

export type Sky = 'clear' | 'cloud' | 'fog' | 'rain' | 'snow' | 'shower' | 'thunder' | 'unknown';

const within = (code: number, from: number, to: number) => code >= from && code <= to;
const isSnow = (code: number) => within(code, 71, 77) || code === 85 || code === 86;

/** WMO weather code to icon (weather guide §5). */
export function skyOf(code: number): Sky {
  if (code === 0) return 'clear';
  if (within(code, 1, 3)) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if (within(code, 51, 67)) return 'rain';
  if (isSnow(code)) return 'snow';
  if (within(code, 80, 82)) return 'shower';
  if (within(code, 95, 99)) return 'thunder';
  return 'unknown';
}

/** Whole degrees with a typographic minus and without «−0». */
export function formatDegrees(value: number): string {
  const n = Math.round(value);
  return n < 0 ? `−${-n}` : String(Math.abs(n));
}

function situationOf({ here, villa }: Weather, denied: boolean): string {
  const [local, there] = [Math.round(here.temperature), Math.round(villa.temperature)];
  const sky = skyOf(here.code);
  if (denied) return 'weather_no_geo';
  if (sky === 'snow') return 'weather_snow';
  if (sky === 'rain' || sky === 'shower') return 'weather_rain';
  if (local >= there) return 'weather_warmer_home';
  return local < 0 ? 'weather_cold' : 'weather_diff';
}

/** The Major's comment. No weather at all is `weather_error`. */
export function weatherLine(weather: Weather | null, denied: boolean): Line {
  if (!weather) return { mascot: 'major', emotion: 'sly', situation: 'weather_error' };
  const [local, there] = [Math.round(weather.here.temperature), Math.round(weather.villa.temperature)];
  return {
    mascot: 'major', emotion: 'sly', situation: situationOf(weather, denied),
    values: { here: formatDegrees(local), there: formatDegrees(there), diff: formatDegrees(there - local) },
  };
}
