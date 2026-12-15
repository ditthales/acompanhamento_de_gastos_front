import type { RouteObject } from 'react-router';
import { RequireAnonymous, RequireAuth } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { Layout } from './Layout';
import { AuthPlaceholderPage, HomePage, NotFoundPage } from './pages';

export const routes: RouteObject[] = [
  {
    element: <RequireAnonymous />,
    children: [
      { path: 'entrar', element: <AuthPlaceholderPage title={t('auth.signInTitle')} /> },
      { path: 'cadastro', element: <AuthPlaceholderPage title={t('auth.signUpTitle')} /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
