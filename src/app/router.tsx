import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { Layout } from '../components/Layout.tsx';
import { AcceptTerms } from '../pages/AcceptTerms.tsx';
import { AdminLayout } from '../pages/admin/AdminLayout.tsx';
import { Deposits } from '../pages/admin/Deposits.tsx';
import { Config } from '../pages/admin/Config.tsx';
import { Ledger } from '../pages/admin/Ledger.tsx';
import { Phrases } from '../pages/admin/Phrases.tsx';
import { Reconcile } from '../pages/admin/Reconcile.tsx';
import { Seasons } from '../pages/admin/Seasons.tsx';
import { Stats } from '../pages/admin/Stats.tsx';
import { TestAccounts } from '../pages/admin/TestAccounts.tsx';
import { Users } from '../pages/admin/Users.tsx';
import { Cashier } from '../pages/Cashier.tsx';
import { Blocked, Pending } from '../pages/GateScreens.tsx';
import { HallOfFame } from '../pages/HallOfFame.tsx';
import { History } from '../pages/History.tsx';
import { Leaderboard } from '../pages/Leaderboard.tsx';
import { LegalPage } from '../pages/LegalPage.tsx';
import { Lobby } from '../pages/Lobby.tsx';
import { Login } from '../pages/Login.tsx';
import { Register } from '../pages/Register.tsx';
import { Roulette } from '../pages/roulette/Roulette.tsx';
import { Rules } from '../pages/Rules.tsx';
import { Slots } from '../pages/slots/Slots.tsx';
import { AdminOnly, AnonOnly, ApprovedOnly, GateScreen } from './guards.tsx';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/terms', element: <LegalPage key="terms" text="terms" /> },
      { path: '/privacy', element: <LegalPage key="privacy" text="privacy" /> },
      { path: '/satire', element: <LegalPage key="satire" text="satire" /> },
      {
        element: <AnonOnly />,
        children: [
          { path: '/login', element: <Login /> },
          { path: '/register', element: <Register /> },
        ],
      },
      { path: '/accept-terms', element: <GateScreen path="/accept-terms"><AcceptTerms /></GateScreen> },
      { path: '/pending', element: <GateScreen path="/pending"><Pending /></GateScreen> },
      { path: '/blocked', element: <GateScreen path="/blocked"><Blocked /></GateScreen> },
      {
        element: <ApprovedOnly />,
        children: [
          { path: '/', element: <Lobby /> },
          { path: '/slots', element: <Slots /> },
          { path: '/roulette', element: <Roulette /> },
          { path: '/cashier', element: <Cashier /> },
          { path: '/leaderboard', element: <Leaderboard /> },
          { path: '/hall-of-fame', element: <HallOfFame /> },
          { path: '/history', element: <History /> },
          { path: '/rules', element: <Rules /> },
          {
            path: '/admin',
            element: <AdminOnly />,
            children: [
              {
                element: <AdminLayout />,
                children: [
                  { index: true, element: <Navigate to="/admin/users" replace /> },
                  { path: 'users', element: <Users /> },
                  { path: 'test-accounts', element: <TestAccounts /> },
                  { path: 'deposits', element: <Deposits /> },
                  { path: 'ledger', element: <Ledger /> },
                  { path: 'phrases', element: <Phrases /> },
                  { path: 'stats', element: <Stats /> },
                  { path: 'reconcile', element: <Reconcile /> },
                  { path: 'seasons', element: <Seasons /> },
                  { path: 'config', element: <Config /> },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
