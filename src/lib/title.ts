import { uk } from '../content/uk.ts';

const names: Array<[string, string]> = [
  ['/terms', uk.footer.terms], ['/privacy', uk.footer.privacy], ['/satire', uk.footer.satire],
  ['/login', uk.auth.loginTitle], ['/register', uk.auth.registerTitle],
  ['/pending', uk.gate.pendingTitle], ['/blocked', uk.gate.blockedTitle],
  ['/slots', uk.slotsName], ['/roulette', uk.rouletteName],
  ['/cashier', uk.nav.cashier], ['/leaderboard', uk.nav.leaderboard], ['/hall-of-fame', uk.nav.hall],
  ['/history', uk.nav.history], ['/rules', uk.nav.rules], ['/admin', uk.admin.title],
];

/** Browser tab title, so that tabs and screen readers can tell the pages apart. */
export function pageTitle(pathname: string): string {
  const name = names.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1];
  return name ? `${name} · ${uk.casinoName}` : uk.casinoName;
}
