import { MantineProvider } from '@mantine/core';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createQueryClient } from '@/api/query-client';
import { Toaster } from '@/components/Toast';
import { SessionProvider } from '@/features/auth/session';
import type { SessionStore } from '@/features/auth/session-store';
import { theme } from './theme';
import { UpdatePrompt } from './UpdatePrompt';

/** Nos testes (Vitest), o Mantine desliga transições e portais, que o jsdom não acompanha. */
const MANTINE_ENV = import.meta.env.MODE === 'test' ? 'test' : 'default';

export function AppProviders({
  children,
  sessionStore,
  queryClient: injectedClient,
}: {
  children: ReactNode;
  sessionStore?: SessionStore;
  /** Só nos testes, para inspecionar o cache. */
  queryClient?: QueryClient;
}) {
  const [queryClient] = useState(() => injectedClient ?? createQueryClient());
  return (
    <MantineProvider theme={theme} env={MANTINE_ENV}>
      <Toaster />
      <UpdatePrompt />
      <QueryClientProvider client={queryClient}>
        <SessionProvider store={sessionStore}>{children}</SessionProvider>
      </QueryClientProvider>
    </MantineProvider>
  );
}
