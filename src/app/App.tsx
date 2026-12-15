import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import type { SessionStore } from '@/features/auth/session-store';
import { AppProviders } from './providers';
import { routes } from './routes';

/** `sessionStore` só nos testes, para cada teste começar com uma sessão nova. */
export function App({ sessionStore }: { sessionStore?: SessionStore } = {}) {
  const [router] = useState(() => createBrowserRouter(routes));
  return (
    <AppProviders sessionStore={sessionStore}>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
