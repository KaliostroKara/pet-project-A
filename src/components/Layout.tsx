import { Link, NavLink, Outlet, ScrollRestoration } from 'react-router';
import { useSession } from '../app/session.tsx';
import { uk } from '../content/uk.ts';
import { useMe } from '../hooks/queries.ts';
import { isActiveAdmin } from '../lib/gate.ts';
import { Button } from './ui/index.tsx';

const footerLink = 'inline-flex min-h-11 items-center px-2 underline underline-offset-4 hover:text-flame';

export function Layout() {
  const { userId, signOut } = useSession();
  const me = useMe();

  return (
    <div className="flex min-h-dvh flex-col">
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
      </header>
      <main className="mx-auto w-full max-w-4xl grow px-4 py-6">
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
