import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { forgetTrail } from '@/lib/history-trail';
import {
  sessionStore,
  type LogoutOptions,
  type SessionStore,
  type WorkspacesReloaded,
} from './session-store';
import type { AuthResponse, MeWorkspace, SessionState, SessionUser } from './types';

export interface SessionContextValue extends SessionState {
  login(res: AuthResponse): Promise<void>;
  logout(options?: LogoutOptions): Promise<void>;
  updateUser(user: SessionUser): void;
  /** Abre outra conta com sessão neste navegador, sem senha (FE-172). Se falhar, nada muda. */
  switchAccount: (userId: string) => Promise<void>;
  /** Abre outro espaço nesta aba. As telas vão por `/trocar-espaco` (FE-140). */
  switchWorkspace: (workspace: MeWorkspace) => void;
  /** Busca de novo os espaços e o papel no aberto (FE-140). */
  reloadWorkspaces: () => Promise<WorkspacesReloaded>;
  /** Limpa tudo neste aparelho depois de excluir a conta (FE-114). */
  forget: () => void;
  /** Tenta falar com o servidor agora, sem esperar a próxima tentativa (FE-103). */
  retry(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * Liga o store de sessão ao React: faz o boot ao montar, limpa todo o cache do TanStack Query
 * quando a sessão acaba ou troca de conta e expõe `user`, `workspaceId`, `role`, `status`, `login()`, `logout()`,
 * `updateUser()` e `retry()`.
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

  useEffect(
    () =>
      store.onSignedOut(() => {
        queryClient.clear();
        forgetTrail();
      }),
    [store, queryClient],
  );

  // O servidor voltou: o que está na tela pode ter falhado (FE-103) ou vir do aparelho (FE-156).
  useEffect(
    () => store.onRecovered(() => void queryClient.invalidateQueries()),
    [store, queryClient],
  );

  useEffect(() => reloadFromBfcacheWhenSignedOut(store), [store]);

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      login: store.login,
      logout: store.logout,
      updateUser: store.updateUser,
      switchAccount: store.switchAccount,
      switchWorkspace: store.switchWorkspace,
      reloadWorkspaces: store.reloadWorkspaces,
      forget: store.forget,
      retry: store.retry,
    }),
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
