import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './touch.css';
import type { QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import type { SessionStore } from '@/features/auth/session-store';
import { AppProviders } from './providers';
import { reportError } from './report-error';
import { routes } from './routes';

/**
 * `sessionStore` e `queryClient` só nos testes, para cada teste começar com uma sessão nova e
 * poder olhar o cache.
 */
export function App({
  sessionStore,
  queryClient,
}: { sessionStore?: SessionStore; queryClient?: QueryClient } = {}) {
  const [router] = useState(() => createBrowserRouter(routes));
  return (
    <AppProviders sessionStore={sessionStore} queryClient={queryClient}>
      <RouterProvider router={router} onError={reportError} />
    </AppProviders>
  );
}
