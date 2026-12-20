import { Navigate, type RouteObject } from 'react-router';
import { AccountsPage } from '@/features/accounts/pages/AccountsPage';
import { CategoriesPage } from '@/features/categories/pages/CategoriesPage';
import { RegistersLayout } from '@/components/registry/RegistersLayout';
import { RequireAnonymous, RequireAuth } from '@/features/auth/guards';
import { SignInPage } from '@/features/auth/pages/SignInPage';
import { SignUpPage } from '@/features/auth/pages/SignUpPage';
import { CycleOutlet } from '@/features/cycles/CycleOutlet';
import { TransactionsPage } from '@/features/transactions/pages/TransactionsPage';
import { CyclesPage } from '@/features/cycles/pages/CyclesPage';
import { CycleDashboardPage } from '@/features/dashboard/pages/CycleDashboardPage';
import { PeoplePage } from '@/features/people/pages/PeoplePage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { SplitRulesPage } from '@/features/split-rules/pages/SplitRulesPage';
import { Layout } from './Layout';
import { HomeRedirect, NotFoundPage, PlaceholderPage, WelcomePlaceholderPage } from './pages';

export const routes: RouteObject[] = [
  {
    element: <RequireAnonymous />,
    children: [
      { path: 'entrar', element: <SignInPage /> },
      { path: 'cadastro', element: <SignUpPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      { index: true, element: <HomeRedirect /> },
      { path: 'bem-vindo', element: <WelcomePlaceholderPage /> },
      {
        element: <Layout />,
        children: [
          { path: 'ciclos', element: <CyclesPage /> },
          {
            path: 'ciclos/:cycleId',
            element: <CycleOutlet />,
            children: [
              { index: true, element: <CycleDashboardPage /> },
              { path: 'lancamentos', element: <TransactionsPage /> },
            ],
          },
          { path: 'prestacoes/*', element: <PlaceholderPage title="pages.installments" /> },
          { path: 'pessoas', element: <PeoplePage /> },
          { path: 'pessoas/*', element: <PlaceholderPage title="pages.people" /> },
          {
            path: 'cadastros',
            element: <RegistersLayout />,
            children: [
              { index: true, element: <Navigate to="contas" replace /> },
              { path: 'contas', element: <AccountsPage /> },
              { path: 'categorias', element: <CategoriesPage /> },
              { path: 'divisao', element: <SplitRulesPage /> },
              { path: 'recorrentes', element: <PlaceholderPage title="pages.recurring" /> },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
          { path: 'configuracoes', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
