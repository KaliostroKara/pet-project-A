import { colorOf, WHEEL_ORDER } from '../../../supabase/functions/_shared/engine/index.ts';

const STEP = 360 / WHEEL_ORDER.length;
const TURNS = 5;
const colors = { green: 'var(--color-felt)', red: 'var(--color-rouge)', black: 'var(--color-ink)' };

/** Wheel at rest with `number` under the pointer. */
export const restingAt = (number: number): number => -WHEEL_ORDER.indexOf(number) * STEP;

/** Rotation that puts `number` under the pointer after some full turns forward from `from`. */
export function rotationTo(number: number, from: number): number {
  const forward = (((restingAt(number) - from) % 360) + 360) % 360;
  return from + TURNS * 360 + forward;
}

const point = (radius: number, degrees: number) => {
  const a = ((degrees - 90) * Math.PI) / 180;
  return `${(radius * Math.cos(a)).toFixed(3)} ${(radius * Math.sin(a)).toFixed(3)}`;
};
const sector = `M ${point(56, -STEP / 2)} L ${point(98, -STEP / 2)} A 98 98 0 0 1 ${point(98, STEP / 2)} L ${point(56, STEP / 2)} A 56 56 0 0 0 ${point(56, -STEP / 2)} Z`;

export function Wheel({ rotation, durationMs }: { rotation: number; durationMs: number }) {
  return (
    <svg viewBox="-104 -110 208 214" aria-hidden className="mx-auto w-full max-w-72">
      <circle r="102" fill="var(--color-gold)" />
      <g style={{ transform: `rotate(${rotation}deg)`, transition: `transform ${durationMs}ms cubic-bezier(0.12, 0.7, 0.12, 1)` }}>
        {WHEEL_ORDER.map((n, i) => (
          <g key={n} transform={`rotate(${i * STEP})`}>
            <path d={sector} fill={colors[colorOf(n)]} stroke="var(--color-gold)" strokeWidth="0.6" />
            <text y="-84" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--color-cream)">{n}</text>
          </g>
        ))}
        <circle r="56" fill="var(--color-panel)" stroke="var(--color-gold)" strokeWidth="2" />
        <path d="M 0 -40 L 8 -8 L 40 0 L 8 8 L 0 40 L -8 8 L -40 0 L -8 -8 Z" fill="var(--color-flame)" />
      </g>
      <path d="M -7 -109 L 7 -109 L 0 -92 Z" fill="var(--color-cream)" stroke="var(--color-ink)" />
    </svg>
  );
}
