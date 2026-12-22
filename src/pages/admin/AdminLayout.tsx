import { NavLink, Outlet } from 'react-router';
import { uk } from '../../content/uk.ts';

const tab = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center border-b-4 px-2 font-heading ${isActive ? 'border-flame text-flame' : 'border-transparent'}`;

export function AdminLayout() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.admin.title}</h1>
      <nav className="flex flex-wrap gap-2">
        <NavLink to="/admin/users" className={tab}>{uk.admin.users}</NavLink>
        <NavLink to="/admin/test-accounts" className={tab}>{uk.admin.testAccounts}</NavLink>
        <NavLink to="/admin/deposits" className={tab}>{uk.admin.deposits}</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
