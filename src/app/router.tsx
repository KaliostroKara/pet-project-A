import { createBrowserRouter, Navigate, Outlet, type RouteObject } from 'react-router';
import { Layout } from '../components/Layout.tsx';
import { Loading } from '../components/ui/index.tsx';
import { Blocked, Pending } from '../pages/GateScreens.tsx';
import { Lobby } from '../pages/Lobby.tsx';
import { Login } from '../pages/Login.tsx';
import { AdminOnly, AnonOnly, ApprovedOnly, GateScreen } from './guards.tsx';
import { loadRoulette, loadSlots } from './games.ts';
import { PageFailed } from './PageFailed.tsx';

type Page = NonNullable<RouteObject['lazy']>;

/** Pages outside the entry path arrive on demand, so the first screen stays small. */
const legal = (text: 'terms' | 'privacy' | 'satire'): Page => async () => {
  const { LegalPage } = await import('../pages/LegalPage.tsx');
  return { element: <LegalPage key={text} text={text} /> };
};

const admin: RouteObject[] = [
  { index: true, element: <Navigate to="/admin/users" replace /> },
  { path: 'users', lazy: async () => ({ Component: (await import('../pages/admin/Users.tsx')).Users }) },
  { path: 'test-accounts', lazy: async () => ({ Component: (await import('../pages/admin/TestAccounts.tsx')).TestAccounts }) },
  { path: 'deposits', lazy: async () => ({ Component: (await import('../pages/admin/Deposits.tsx')).Deposits }) },
  { path: 'ledger', lazy: async () => ({ Component: (await import('../pages/admin/Ledger.tsx')).Ledger }) },
  { path: 'phrases', lazy: async () => ({ Component: (await import('../pages/admin/Phrases.tsx')).Phrases }) },
  { path: 'stats', lazy: async () => ({ Component: (await import('../pages/admin/Stats.tsx')).Stats }) },
  { path: 'reconcile', lazy: async () => ({ Component: (await import('../pages/admin/Reconcile.tsx')).Reconcile }) },
  { path: 'seasons', lazy: async () => ({ Component: (await import('../pages/admin/Seasons.tsx')).Seasons }) },
  { path: 'config', lazy: async () => ({ Component: (await import('../pages/admin/Config.tsx')).Config }) },
];

const pages: RouteObject[] = [
  { path: '/terms', lazy: legal('terms') },
  { path: '/privacy', lazy: legal('privacy') },
  { path: '/satire', lazy: legal('satire') },
  {
    element: <AnonOnly />,
    children: [
      { path: '/login', element: <Login /> },
      { path: '/register', lazy: async () => ({ Component: (await import('../pages/Register.tsx')).Register }) },
    ],
  },
  {
    path: '/accept-terms',
    element: <GateScreen path="/accept-terms"><Outlet /></GateScreen>,
    children: [{ index: true, lazy: async () => ({ Component: (await import('../pages/AcceptTerms.tsx')).AcceptTerms }) }],
  },
  { path: '/pending', element: <GateScreen path="/pending"><Pending /></GateScreen> },
  { path: '/blocked', element: <GateScreen path="/blocked"><Blocked /></GateScreen> },
  {
    element: <ApprovedOnly />,
    children: [
      { path: '/', element: <Lobby /> },
      { path: '/slots', lazy: async () => ({ Component: (await loadSlots()).Slots }) },
      { path: '/roulette', lazy: async () => ({ Component: (await loadRoulette()).Roulette }) },
      { path: '/cashier', lazy: async () => ({ Component: (await import('../pages/Cashier.tsx')).Cashier }) },
      { path: '/leaderboard', lazy: async () => ({ Component: (await import('../pages/Leaderboard.tsx')).Leaderboard }) },
      { path: '/hall-of-fame', lazy: async () => ({ Component: (await import('../pages/HallOfFame.tsx')).HallOfFame }) },
      { path: '/history', lazy: async () => ({ Component: (await import('../pages/History.tsx')).History }) },
      { path: '/rules', lazy: async () => ({ Component: (await import('../pages/Rules.tsx')).Rules }) },
      {
        path: '/admin',
        element: <AdminOnly />,
        children: [{ lazy: async () => ({ Component: (await import('../pages/admin/AdminLayout.tsx')).AdminLayout }), children: admin }],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];

export const routes: RouteObject[] = [
  // The inner boundary keeps the header and the footer when one page fails to load.
  { element: <Layout />, hydrateFallbackElement: <Loading page />, children: [{ errorElement: <PageFailed />, children: pages }] },
];

export const router = createBrowserRouter(routes);
