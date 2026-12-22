import { useEffect } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigation } from 'react-router';
import { useSession } from '../app/session.tsx';
import { uk } from '../content/uk.ts';
import { useMe } from '../hooks/queries.ts';
import { gateFor, isActiveAdmin } from '../lib/gate.ts';
import { pageTitle } from '../lib/title.ts';
import { Button } from './ui/index.tsx';

const sections = [['cashier', '/cashier'], ['leaderboard', '/leaderboard'], ['hall', '/hall-of-fame'], ['history', '/history'], ['rules', '/rules']] as const;
const footerLink = 'inline-flex min-h-11 items-center px-2 underline underline-offset-4 hover:text-flame';

export function Layout() {
  const { userId, signOut } = useSession();
  const me = useMe();
  const { pathname } = useLocation();
  const loading = useNavigation().state === 'loading';

  useEffect(() => {
    document.title = pageTitle(pathname);
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-gold focus:p-3 focus:text-ink">{uk.common.skip}</a>
      {loading && <p role="status" className="fixed inset-x-0 top-0 z-50 bg-gold py-1 text-center text-sm text-ink">{uk.common.loading}</p>}
      <header className="poster-rays border-b-4 border-flame">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link to="/" className="mr-auto inline-flex min-h-11 items-center font-heading text-2xl font-bold uppercase tracking-wider text-flame">
            {uk.casinoName}
          </Link>
          {me.data && isActiveAdmin(me.data) && (
            <NavLink to="/admin/users" className="inline-flex min-h-11 items-center underline underline-offset-4">
              {uk.admin.title}
            </NavLink>
          )}
          {userId && <Button variant="secondary" onClick={() => void signOut()}>{uk.common.signOut}</Button>}
        </div>
        {me.data && gateFor(me.data) === null && (
          <nav aria-label={uk.nav.label} className="mx-auto flex max-w-4xl flex-wrap gap-x-4 px-4 pb-1">
            {sections.map(([name, path]) => (
              <NavLink key={name} to={path} className={({ isActive }) => `inline-flex min-h-11 min-w-11 items-center font-heading ${isActive ? 'text-flame' : ''}`}>
                {uk.nav[name]}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1} aria-busy={loading} className="mx-auto w-full max-w-4xl grow px-4 py-6 outline-none">
        <Outlet />
      </main>
      <footer className="border-t border-line px-4 py-4 text-center text-sm text-muted">
        <nav className="flex flex-wrap justify-center gap-x-2">
          <Link to="/terms" className={footerLink}>{uk.footer.terms}</Link>
          <Link to="/privacy" className={footerLink}>{uk.footer.privacy}</Link>
          <Link to="/satire" className={footerLink}>{uk.footer.satire}</Link>
        </nav>
        <p>{uk.footer.line}</p>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
