import type { RouteObject } from 'react-router';
import { RequireAnonymous, RequireAuth } from '@/features/auth/guards';
import { SignUpPage } from '@/features/auth/pages/SignUpPage';
import { CycleOutlet } from '@/features/cycles/CycleOutlet';
import { t } from '@/i18n/pt-BR';
import { Layout } from './Layout';
import {
  AuthPlaceholderPage,
  HomeRedirect,
  NotFoundPage,
  PlaceholderPage,
  WelcomePlaceholderPage,
} from './pages';

export const routes: RouteObject[] = [
  {
    element: <RequireAnonymous />,
    children: [
      { path: 'entrar', element: <AuthPlaceholderPage title={t('auth.signInTitle')} /> },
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
          { path: 'ciclos', element: <PlaceholderPage title="pages.cycles" /> },
          {
            path: 'ciclos/:cycleId',
            element: <CycleOutlet />,
            children: [
              { index: true, element: <PlaceholderPage title="pages.dashboard" /> },
              { path: 'lancamentos', element: <PlaceholderPage title="pages.transactions" /> },
            ],
          },
          { path: 'prestacoes/*', element: <PlaceholderPage title="pages.installments" /> },
          { path: 'pessoas/*', element: <PlaceholderPage title="pages.people" /> },
          { path: 'cadastros/*', element: <PlaceholderPage title="pages.registers" /> },
          { path: 'configuracoes', element: <PlaceholderPage title="pages.settings" /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
