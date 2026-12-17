import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { sessionStore, type SessionStore } from './session-store';
import type { AuthResponse, SessionState } from './types';

export interface SessionContextValue extends SessionState {
  login(res: AuthResponse): Promise<void>;
  logout(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * Liga o store de sessão ao React: faz o boot ao montar, limpa todo o cache do TanStack Query
 * quando a sessão acaba e expõe `user`, `workspaceId`, `role`, `status`, `login()` e `logout()`.
 */
export function SessionProvider({
  children,
  store = sessionStore,
}: {
  children: ReactNode;
  store?: SessionStore;
}) {
  const queryClient = useQueryClient();
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.start();
    return () => store.stop();
  }, [store]);

  useEffect(() => store.onSignedOut(() => queryClient.clear()), [store, queryClient]);

  useEffect(() => reloadFromBfcacheWhenSignedOut(store), [store]);

  const value = useMemo<SessionContextValue>(
    () => ({ ...state, login: store.login, logout: store.logout }),
    [state, store],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/**
 * Página que volta do cache de navegação (bfcache) reaparece como estava, sem rodar o boot. Se a
 * sessão já não está ativa (saiu nesta aba ou noutra), recarrega para não mostrar dados antigos
 * (FE-012).
 */
export function reloadFromBfcacheWhenSignedOut(
  store: Pick<SessionStore, 'getState'>,
  reload: () => void = () => window.location.reload(),
): () => void {
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted && store.getState().status !== 'authenticated') reload();
  };
  window.addEventListener('pageshow', onPageShow);
  return () => window.removeEventListener('pageshow', onPageShow);
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession precisa estar dentro de <SessionProvider>');
  return value;
}
