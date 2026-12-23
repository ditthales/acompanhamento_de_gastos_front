import { api, registerSession } from '@/api/client';
import { ApiError } from '@/api/errors';
import { createSessionChannel, type SessionChannel, type SessionMessage } from './channel';
import {
  flushPendingLogout,
  hasPendingLogout,
  onPendingLogoutChange,
  signOut,
} from './pending-logout';
import type { AuthResponse, MeResponse, SessionState, SessionUser, TokenResponse } from './types';

/** Renova este tempo antes do vencimento do access token. */
export const REFRESH_MARGIN_MS = 60_000;
/** Se a renovação proativa falhar por rede, tenta de novo depois deste tempo. */
export const REFRESH_RETRY_MS = 15_000;

const ANONYMOUS: SessionState = {
  status: 'anonymous',
  user: null,
  workspaceId: null,
  role: null,
  workspaces: [],
};
const LOADING: SessionState = { ...ANONYMOUS, status: 'loading' };

export interface LogoutOptions {
  /** Sai de todos os dispositivos (`{ "all_sessions": true }`, BE-014). */
  allSessions?: boolean;
}

export interface SessionStoreOptions {
  /** Canal entre abas. Padrão: `BroadcastChannel('session')`, criado em `start()`. */
  createChannel?: () => SessionChannel;
}

export type SessionStore = ReturnType<typeof createSessionStore>;

/**
 * Sessão fora do React (FE-003). O access token fica só em memória, nesta closure; o refresh
 * fica no cookie `HttpOnly` que o JavaScript não lê (BE-013). O cliente HTTP lê o token pela
 * ponte `registerSession`, e o React lê o estado com `subscribe`/`getState`.
 */
export function createSessionStore(options: SessionStoreOptions = {}) {
  const createChannel = options.createChannel ?? createSessionChannel;

  let state: SessionState = LOADING;
  let accessToken: string | null = null;
  let expiresAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let bootPromise: Promise<void> | null = null;
  let refreshPromise: Promise<void> | null = null;
  /** Muda a cada login/logout, para descartar respostas que chegam depois. */
  let generation = 0;

  let channel: SessionChannel | null = null;
  let detach: (() => void) | null = null;

  const listeners = new Set<() => void>();
  const signedOutListeners = new Set<() => void>();

  function setState(next: SessionState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function cancelTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function schedule(delayMs: number) {
    cancelTimer();
    // Sem canal = store parado (componente desmontado): não deixa timer solto.
    if (!channel) return;
    timer = setTimeout(() => void proactiveRefresh(), Math.max(0, delayMs));
  }

  function scheduleFromExpiry() {
    if (expiresAt === null) return;
    schedule(expiresAt - Date.now() - REFRESH_MARGIN_MS);
  }

  function setTokens(res: TokenResponse) {
    accessToken = res.access_token;
    expiresAt = Date.now() + res.expires_in * 1000;
    scheduleFromExpiry();
  }

  /**
   * Apaga a sessão local. Não chama a API nem avisa as outras abas. `reason` marca o estado
   * anônimo quando alguém clicou em Sair.
   */
  function clearLocal(reason?: 'logout') {
    const wasSignedIn = state.status === 'authenticated';
    generation += 1;
    accessToken = null;
    expiresAt = null;
    cancelTimer();
    setState({
      ...ANONYMOUS,
      ...(reason && { signedOutBy: reason }),
      ...(hasPendingLogout() && { pendingLogout: true }),
    });
    if (wasSignedIn) signedOutListeners.forEach((listener) => listener());
  }

  /** O aviso da tela de entrada acompanha a marca, mudada aqui ou em outra aba. */
  function syncPendingLogout() {
    if (state.status !== 'anonymous') return;
    const pending = hasPendingLogout();
    if (pending === (state.pendingLogout ?? false)) return;
    setState({ ...state, pendingLogout: pending || undefined });
  }

  /** `POST /v1/auth/refresh`, uma por vez: o timer e o cliente HTTP dividem a mesma promessa. */
  function refresh(): Promise<void> {
    const current = generation;
    refreshPromise ??= api
      .post<TokenResponse>('/v1/auth/refresh')
      .then((res) => {
        // Logout durante a renovação: não ressuscita o token.
        if (current === generation) setTokens(res);
      })
      .finally(() => {
        refreshPromise = null;
      });
    return refreshPromise;
  }

  async function proactiveRefresh() {
    timer = undefined;
    const current = generation;
    try {
      await refresh();
    } catch (error) {
      if (current !== generation) return;
      const sessionGone = error instanceof ApiError && error.status === 401;
      const tokenExpired = expiresAt === null || Date.now() >= expiresAt;
      if (sessionGone || tokenExpired) clearLocal();
      else schedule(REFRESH_RETRY_MS);
    }
  }

  async function loadMe(): Promise<MeResponse> {
    return api.get<MeResponse>('/v1/me');
  }

  function authenticate(me: MeResponse, user: SessionUser, workspaceId: string | null) {
    setState({
      status: 'authenticated',
      user,
      workspaceId,
      role: me.workspaces.find((w) => w.id === workspaceId)?.role ?? null,
      workspaces: me.workspaces,
    });
  }

  /**
   * Boot: refresh pelo cookie → `/v1/me` → `authenticated`. Qualquer falha → `anonymous`. Com uma
   * saída pendente (FE-102), sai primeiro; se ainda não der, não renova o cookie de quem saiu.
   */
  async function boot(): Promise<void> {
    const current = ++generation;
    setState(LOADING);
    const reason = hasPendingLogout() ? 'logout' : undefined;
    try {
      await flushPendingLogout();
      if (current !== generation) return;
      if (hasPendingLogout()) {
        clearLocal(reason);
        return;
      }
      await refresh();
      const me = await loadMe();
      if (current !== generation) return;
      const { id, email, display_name, locale, timezone } = me;
      authenticate(me, { id, email, display_name, locale, timezone }, me.default_workspace_id);
    } catch {
      if (current === generation) clearLocal(reason);
    }
  }

  function onMessage(message: SessionMessage) {
    if (message.type === 'logout') {
      // Outra aba saiu: esta guarda a rota no `next`, como quando a sessão vence (FE-003).
      clearLocal();
    } else if (state.status === 'anonymous') {
      // Outra aba entrou: o cookie de refresh agora vale aqui também.
      bootPromise = boot();
    }
  }

  const store = {
    getState: (): SessionState => state,

    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Chamado quando a sessão acaba (logout, outra aba saiu, refresh falhou). */
    onSignedOut: (listener: () => void): (() => void) => {
      signedOutListeners.add(listener);
      return () => signedOutListeners.delete(listener);
    },

    getAccessToken: (): string | null => accessToken,

    refresh,

    /**
     * Liga o canal entre abas e a ponte com o cliente HTTP e faz o boot. Pode ser chamado de
     * novo depois de `stop()` (o `StrictMode` monta duas vezes): o boot roda uma vez só.
     */
    start: (): Promise<void> => {
      if (!channel) {
        channel = createChannel();
        const unsubscribe = channel.subscribe(onMessage);
        const unwatch = onPendingLogoutChange(syncPendingLogout);
        const onOnline = () => void flushPendingLogout();
        window.addEventListener('online', onOnline);
        const unregister = registerSession({
          getAccessToken: () => accessToken,
          refresh,
          clear: () => clearLocal(),
        });
        detach = () => {
          unsubscribe();
          unregister();
          unwatch();
          window.removeEventListener('online', onOnline);
        };
        scheduleFromExpiry();
      }
      bootPromise ??= boot();
      return bootPromise;
    },

    /** Desliga canal, ponte e timer. A sessão em memória continua para um novo `start()`. */
    stop: (): void => {
      cancelTimer();
      detach?.();
      detach = null;
      channel?.close();
      channel = null;
    },

    /**
     * Depois de login (FE-011) ou cadastro (FE-010): grava o token e o usuário da resposta,
     * busca o papel em `/v1/me` e avisa as outras abas.
     */
    login: async (res: AuthResponse): Promise<void> => {
      const current = ++generation;
      bootPromise = Promise.resolve();
      setTokens(res);
      try {
        const me = await loadMe();
        if (current !== generation) return;
        authenticate(me, res.user, res.default_workspace_id);
        channel?.post({ type: 'login' });
      } catch (error) {
        if (current === generation) clearLocal();
        throw error;
      }
    },

    /**
     * Troca o usuário da sessão depois de `PATCH /v1/me` (FE-013): o cabeçalho e o menu mostram
     * o nome novo na hora. Fora de uma sessão ativa não faz nada.
     */
    updateUser: (user: SessionUser): void => {
      if (state.status !== 'authenticated') return;
      setState({ ...state, user });
    },

    /**
     * Sai (FE-012): chama `POST /v1/auth/logout` (BE-014) e, mesmo se a API falhar, apaga as
     * preferências do app no `localStorage`, limpa a sessão (o `SessionProvider` limpa todo o
     * cache do TanStack Query) e avisa as outras abas. O guarda leva para `/entrar`.
     * `allSessions` (FE-013) manda `{ all_sessions: true }` e encerra todos os dispositivos.
     * Sem resposta do servidor, a saída fica pendente (FE-102).
     */
    logout: async ({ allSessions = false }: LogoutOptions = {}): Promise<void> => {
      await signOut(allSessions);
      clearLocal('logout');
      channel?.post({ type: 'logout' });
    },
  };

  return store;
}

/** Sessão do app. Os testes criam stores próprios com `createSessionStore`. */
export const sessionStore = createSessionStore();
