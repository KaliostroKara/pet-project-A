export const loadSlots = () => import('../pages/slots/Slots.tsx');
export const loadRoulette = () => import('../pages/roulette/Roulette.tsx');

/** Fetches both games in advance, so that a tap in the lobby opens them at once. */
export function preloadGames(): void {
  // Opening the game asks again and reports a failure.
  for (const load of [loadSlots, loadRoulette]) load().catch(() => undefined);
}
