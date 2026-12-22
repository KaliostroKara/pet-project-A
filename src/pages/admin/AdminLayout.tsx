import { NavLink, Outlet } from 'react-router';
import { uk } from '../../content/uk.ts';

const tab = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center border-b-4 px-2 font-heading ${isActive ? 'border-flame text-flame' : 'border-transparent'}`;

const pages = [
  ['users', uk.admin.users], ['test-accounts', uk.admin.testAccounts], ['deposits', uk.admin.deposits], ['ledger', uk.admin.ledger],
  ['phrases', uk.admin.phrases], ['stats', uk.admin.stats], ['reconcile', uk.admin.reconcile], ['seasons', uk.admin.seasons], ['config', uk.admin.config],
] as const;

export function AdminLayout() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.admin.title}</h1>
      <nav aria-label={uk.admin.title} className="flex flex-wrap gap-2">
        {pages.map(([path, name]) => <NavLink key={path} to={`/admin/${path}`} className={tab}>{name}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
