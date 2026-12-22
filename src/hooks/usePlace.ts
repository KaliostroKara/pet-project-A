import { useEffect, useState } from 'react';

export interface Place {
  lat: number;
  lon: number;
  /** `player` is the browser's answer. `denied` and `waiting` stand for Kyiv. */
  source: 'player' | 'denied' | 'waiting';
}

const KYIV = { lat: 50.45, lon: 30.52 };
const TIMEOUT_MS = 8_000;

/**
 * Asks the browser for a rough position (weather guide §2). An unanswered prompt shows Kyiv after
 * eight seconds, and a later answer still replaces it. Nothing is stored.
 */
export function usePlace(): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    let active = true;
    const settle = (next: Place) => {
      if (active) setPlace(next);
    };
    const denied = () => settle({ ...KYIV, source: 'denied' });
    const timer = window.setTimeout(() => settle({ ...KYIV, source: 'waiting' }), TIMEOUT_MS);
    const answered = (next: () => void) => {
      window.clearTimeout(timer);
      next();
    };
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => answered(() => settle({ lat: coords.latitude, lon: coords.longitude, source: 'player' })),
        () => answered(denied),
        { enableHighAccuracy: false, timeout: TIMEOUT_MS, maximumAge: 3_600_000 },
      );
    } else {
      queueMicrotask(() => answered(denied));
    }
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);
  return place;
}
