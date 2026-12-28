import { api, registerSession } from '@/api/client';
import { ApiError, isApiError } from '@/api/errors';
import {
  clearSaved,
  hasSavedOfOthers,
  keepOnly,
  readSession,
  type SavedSession,
} from '@/features/offline/storage';
import { ptBR } from '@/i18n/pt-BR';
import { setBadge } from '@/lib/app-badge';
import { releaseDevice } from '@/features/notifications/lib/push';
import { discardAllOf } from '@/features/transactions/lib/outbox';
import { clearAccountStorage, clearAppStorage, setPreferenceOwner } from '@/lib/storage';
import {
  adoptInTab,
  chosenAccount,
  forgetAccount,
  NO_ACCOUNT,
  rememberAccount,
} from './account-choice';
import { createSessionChannel, type SessionChannel, type SessionMessage } from './channel';
import {
  dropPendingLogout,
  flushPendingLogout,
  hasPendingLogout,
  onPendingLogoutChange,
  signOut,
} from './pending-logout';
import type {
  AuthResponse,
  DeviceAccounts,
  MeResponse,
  MeWorkspace,
  SessionState,
  SessionUser,
  TokenResponse,
} from './types';
import { chooseWorkspace, findArchived, keepInTab, rememberWorkspace } from './workspace-choice';

/** Renova este tempo antes do vencimento do access token. */
export const REFRESH_MARGIN_MS = 60_000;
/** Se a renovação proativa falhar por rede, tenta de novo depois deste tempo. */
export const REFRESH_RETRY_MS = 15_000;
/** Com o servidor fora do ar (FE-103), espera entre as tentativas. A última se repete. */
export const UNAVAILABLE_RETRY_MS = [2_000, 5_000, 10_000, 30_000] as const;
/** Fica abaixo da tolerância de 10 s do backend para repetir um refresh já usado (BE-013). */
export const SESSION_TIMEOUT_MS = 8_000;
/** Com dados guardados no aparelho, abre por eles se o servidor demorar mais que isto (FE-156). */
export const SAVED_AFTER_MS = 3_000;
/** Quanto sair espera o navegador cancelar as notificações deste aparelho (FE-158). */
const RELEASE_TIMEOUT_MS = 1_000;

const ANONYMOUS: SessionState = {
  status: 'anonymous',
  user: null,
  workspaceId: null,
  role: null,
  workspaces: [],
};
const LOADING: SessionState = { ...ANONYMOUS, status: 'loading' };

const signedOutError = () =>
  new ApiError({
    status: 401,
    code: 'UNAUTHENTICATED',
    message: ptBR.apiErrors.codes.UNAUTHENTICATED,
  });
const isUnauthorized = (error: unknown) => isApiError(error) && error.status === 401;

const sessionUser = (me: MeResponse): SessionUser => {
  const { id, email, display_name, locale, timezone, email_verified_at, is_demo } = me;
  return { id, email, display_name, locale, timezone, email_verified_at, is_demo };
};

/** `false` se a promessa ainda não terminou, bem ou mal, depois de `ms`. */
function settledWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    promise.then(done, done);
  });
}

export interface LogoutOptions {
  /** Sai de todos os dispositivos (`{ "all_sessions": true }`, BE-014). */
  allSessions?: boolean;
  /** Sai de todas as contas deste navegador (`{ "all_accounts": true }`, BE-212). */
  allAccounts?: boolean;
}

/** O que houve com o espaço aberto ao conferir a lista no servidor (FE-140). */
export interface WorkspacesReloaded {
  /** `lost`: a pessoa saiu dele. A sessão só muda quando a tela for para o `fallback`. */
  current: 'kept' | 'archived' | 'lost';
  /** O espaço para onde ir: o padrão. */
  fallback: MeWorkspace | null;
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
 *
 * O navegador pode ter sessão de várias contas (FE-172, D-052). Este store abre uma por vez, a da aba, e
 * toda renovação diz qual é.
 */
export function createSessionStore(options: SessionStoreOptions = {}) {
  const createChannel = options.createChannel ?? createSessionChannel;

  let state: SessionState = LOADING;
  let accessToken: string | null = null;
  let expiresAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let bootPromise: Promise<void> | null = null;
  /** Tentativa de abrir a sessão em andamento, para o botão, o timer e o `online` não somarem. */
  let opening: Promise<void> | null = null;
  /** Falhas seguidas com o servidor fora do ar: escolhe a próxima espera. */
  let failures = 0;
  /** Muda a cada login, logout e troca de conta, para descartar respostas que chegam depois. */
  let generation = 0;
  /** A renovação a caminho. A de uma conta que já não é a da aba não serve à outra. */
  let refreshing: { promise: Promise<void>; generation: number } | null = null;
  /** A conta desta aba. `null`: ninguém escolheu, e o servidor decide. `NO_ACCOUNT`: saíram dela. */
  let account: string | null = null;

  let channel: SessionChannel | null = null;
  let detach: (() => void) | null = null;

  const listeners = new Set<() => void>();
  const signedOutListeners = new Set<() => void>();
  const recoveredListeners = new Set<() => void>();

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
    timer = setTimeout(() => void retryNow(), Math.max(0, delayMs));
  }

  /** Servidor fora do ar: a próxima tentativa, respeitando o `Retry-After` de um `429`. */
  function scheduleRetry(error: unknown) {
    const delay = UNAVAILABLE_RETRY_MS[Math.min(failures, UNAVAILABLE_RETRY_MS.length - 1)]!;
    failures += 1;
    const asked = isApiError(error) ? (error.retryAfter ?? 0) * 1000 : 0;
    schedule(Math.max(delay, asked));
  }

  function scheduleFromExpiry() {
    if (expiresAt === null) return;
    schedule(expiresAt - Date.now() - REFRESH_MARGIN_MS);
  }

  function setTokens(res: TokenResponse) {
    accessToken = res.access_token;
    expiresAt = Date.now() + res.expires_in * 1000;
    scheduleFromExpiry();
    if (state.serverDown) {
      failures = 0;
      setState({ ...state, serverDown: undefined });
      recoveredListeners.forEach((listener) => listener());
    }
  }

  /** Tira da memória e da tela tudo da conta aberta. O que está gravado dela continua. */
  function leave(next: SessionState) {
    const wasSignedIn = state.status === 'authenticated';
    generation += 1;
    // O número no ícone é de quem saiu (FE-159).
    void setBadge(0);
    accessToken = null;
    expiresAt = null;
    cancelTimer();
    setPreferenceOwner(null);
    setState(next);
    if (wasSignedIn) signedOutListeners.forEach((listener) => listener());
  }

  function leaveAnonymous(reason?: 'logout') {
    leave({
      ...ANONYMOUS,
      ...(reason && { signedOutBy: reason }),
      ...(hasPendingLogout() && { pendingLogout: true }),
    });
  }

  /**
   * Apaga a sessão local desta conta e o que ela guardou no aparelho. Não chama a API nem avisa as outras
   * abas. `reason` marca o estado anônimo quando alguém clicou em Sair.
   */
  function clearLocal(reason?: 'logout') {
    const id = state.user?.id ?? account;
    if (id !== NO_ACCOUNT) void clearSaved(id ?? undefined);
    leaveAnonymous(reason);
  }

  /** O aviso da tela de entrada acompanha a marca, mudada aqui ou em outra aba. */
  function syncPendingLogout() {
    if (state.status !== 'anonymous') return;
    const pending = hasPendingLogout();
    if (pending === (state.pendingLogout ?? false)) return;
    setState({ ...state, pendingLogout: pending || undefined });
  }

  const renew = (userId: string | null) =>
    api.post<TokenResponse>('/v1/auth/refresh', userId ? { user_id: userId } : undefined, {
      signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
    });

  /** `POST /v1/auth/refresh`, uma por vez: o timer e o cliente HTTP dividem a mesma promessa. */
  function refresh(): Promise<void> {
    const current = generation;
    if (refreshing?.generation === current) return refreshing.promise;
    const promise = renew(account)
      .then((res) => {
        // Logout durante a renovação: não ressuscita o token.
        if (current !== generation) return;
        setTokens(res);
        if (state.unconfirmed) void confirm(current);
      })
      .catch((error: unknown) => {
        if (current === generation && state.status === 'authenticated') onRefreshFailed(error);
        throw error;
      })
      .finally(() => {
        if (refreshing?.promise === promise) refreshing = null;
      });
    refreshing = { promise, generation: current };
    return promise;
  }

  /** Durante o uso, só o `401` encerra a sessão. O que está na tela continua lá. */
  function onRefreshFailed(error: unknown) {
    if (isUnauthorized(error)) return clearLocal();
    if (expiresAt !== null && Date.now() < expiresAt) return schedule(REFRESH_RETRY_MS);
    scheduleRetry(error);
    if (!state.serverDown) setState({ ...state, serverDown: true });
  }

  /** Renova a sessão ativa ou, se o app ainda não abriu, tenta abrir de novo. */
  async function retryNow(): Promise<void> {
    cancelTimer();
    if (state.status === 'unavailable') await (opening ?? open());
    // A falha já foi tratada em `onRefreshFailed`.
    else if (state.status === 'authenticated') await refresh().catch(() => undefined);
  }

  /** Com `token`, confere uma conta que ainda não é a da aba. */
  async function loadMe(token?: string): Promise<MeResponse> {
    return api.get<MeResponse>('/v1/me', {
      signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
      token,
    });
  }

  /** Daqui em diante a aba é desta conta. Antes do `setState`: as telas já leem as preferências dela. */
  function own(userId: string) {
    account = userId;
    rememberAccount(userId);
    setPreferenceOwner(userId);
  }

  /** O espaço aberto e o papel nele. */
  const opened = (workspace: MeWorkspace | null) => ({
    workspaceId: workspace?.id ?? null,
    role: workspace?.role ?? null,
    archived: workspace?.archived_at ? (true as const) : undefined,
  });

  function authenticate(me: MeResponse, user: SessionUser, workspace: MeWorkspace | null) {
    failures = 0;
    // Uma nova tentativa pode ter tomado o lugar do timer da renovação.
    scheduleFromExpiry();
    own(user.id);
    setState({
      status: 'authenticated',
      user,
      ...opened(workspace),
      workspaces: me.workspaces,
    });
    // Recarregar esta aba volta ao mesmo espaço, mesmo que outra aba troque o do aparelho.
    if (workspace) keepInTab(user.id, workspace);
    void dropSavedOfSignedOut(user.id);
  }

  /** Uma conta pode ter perdido a sessão sem ser aberta aqui: o que ela guardou sai do aparelho. */
  async function dropSavedOfSignedOut(userId: string): Promise<void> {
    if (!(await hasSavedOfOthers(userId))) return;
    try {
      const { data } = await api.get<DeviceAccounts>('/v1/auth/accounts', {
        signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
      });
      await keepOnly([userId, ...data.map(({ id }) => id)]);
    } catch {
      // Sem resposta, ninguém sabe quem saiu. Fica para a próxima abertura.
    }
  }

  /**
   * Abre a conta que o servidor acabou de confirmar. Só aqui a anterior sai, então uma falha antes não muda
   * nada na aba.
   */
  async function enter(tokens: TokenResponse, me: MeResponse, user: SessionUser): Promise<void> {
    if (state.status === 'authenticated') leave(LOADING);
    else generation += 1;
    const current = generation;
    bootPromise = Promise.resolve();
    account = user.id;
    setTokens(tokens);
    const workspace = await chooseWorkspace(me);
    if (current === generation) authenticate(me, user, workspace);
  }

  /**
   * Boot: refresh pelo cookie → `/v1/me` → `authenticated`. `401` → `anonymous`; sem resposta do
   * servidor → o que está guardado no aparelho (FE-156) ou `unavailable`, que tenta de novo sozinho (FE-103). Com uma
   * saída pendente desta conta (FE-102), sai primeiro; se ainda não der, não renova o cookie de quem saiu. Depois de
   * sair, não abre outra conta sozinho (FE-172).
   */
  async function boot(): Promise<void> {
    const current = ++generation;
    failures = 0;
    setState(LOADING);
    account = chosenAccount();
    const reason = hasPendingLogout(account) ? 'logout' : undefined;
    const flushed = flushPendingLogout();
    // A saída que falta de outra conta não atrasa esta.
    if (reason) await flushed;
    if (current !== generation) return;
    if (account === NO_ACCOUNT) leaveAnonymous(reason);
    else if (hasPendingLogout(account)) clearLocal(reason);
    else await open(reason);
  }

  function open(reason?: 'logout'): Promise<void> {
    const attempt = tryOpen(generation, reason).finally(() => {
      if (opening === attempt) opening = null;
    });
    opening = attempt;
    return attempt;
  }

  /** Sem resposta do servidor, abre pelo que está guardado no aparelho (FE-156). */
  function openSaved({ user, workspaces, workspaceId }: SavedSession) {
    own(user.id);
    setState({
      status: 'authenticated',
      user,
      ...opened(workspaces.find((w) => w.id === workspaceId) ?? null),
      workspaces,
      serverDown: true,
      unconfirmed: true,
    });
  }

  /** O servidor voltou: confere de quem é a sessão, os espaços e o papel. */
  async function confirm(current: number): Promise<void> {
    try {
      const me = await loadMe();
      if (current !== generation || !state.unconfirmed) return;
      if (me.id !== state.user?.id) {
        clearLocal();
        bootPromise = boot();
        return;
      }
      const workspace = await chooseWorkspace(me);
      if (current !== generation) return;
      authenticate(me, sessionUser(me), workspace);
    } catch (error) {
      if (current !== generation) return;
      if (isUnauthorized(error)) clearLocal();
      else scheduleRetry(error);
    }
  }

  async function tryOpen(current: number, reason?: 'logout'): Promise<void> {
    const saved = await readSession(account);
    if (current !== generation) return;
    try {
      // `/v1/me` falhou depois de renovar: o token ainda vale, repete só a segunda parte.
      if (expiresAt === null || Date.now() >= expiresAt) {
        const renewed = refresh();
        if (saved && !(await settledWithin(renewed, SAVED_AFTER_MS))) {
          if (current === generation) openSaved(saved);
          return;
        }
        await renewed;
      }
      const me = await loadMe();
      if (current !== generation) return;
      const workspace = await chooseWorkspace(me);
      if (current !== generation) return;
      authenticate(me, sessionUser(me), workspace);
    } catch (error) {
      if (current !== generation) return;
      if (isUnauthorized(error)) return clearLocal(reason);
      scheduleRetry(error);
      if (saved) return openSaved(saved);
      if (state.status !== 'unavailable') setState({ ...ANONYMOUS, status: 'unavailable' });
    }
  }

  function onMessage(message: SessionMessage) {
    if (message.type === 'logout') {
      // Outra aba saiu: esta guarda a rota no `next`, como quando a sessão vence (FE-003). Só se estiver na
      // mesma conta (FE-172).
      if (!message.account || message.account === (state.user?.id ?? account)) clearLocal();
    } else if (state.status === 'anonymous' || state.status === 'unavailable') {
      // Outra aba entrou: esta, que não tem conta aberta, vai junto.
      if (message.account) adoptInTab(message.account);
      bootPromise = boot();
    }
  }

  /** Já saiu no servidor, ou ficou a marca. `null` é de todas as contas. */
  function signedOutOf(userId: string | null) {
    clearLocal('logout');
    account = NO_ACCOUNT;
    channel?.post({ type: 'logout', ...(userId && { account: userId }) });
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

    /** Chamado quando o servidor volta a responder depois de `serverDown` (FE-103). */
    onRecovered: (listener: () => void): (() => void) => {
      recoveredListeners.add(listener);
      return () => recoveredListeners.delete(listener);
    },

    getAccessToken: (): string | null => accessToken,

    /** "Tentar de novo" (FE-103). */
    retry: (): Promise<void> => retryNow(),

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
        const onOnline = () => {
          void flushPendingLogout();
          if (state.status === 'unavailable' || state.serverDown) void retryNow();
        };
        window.addEventListener('online', onOnline);
        // O iPhone congela os timers em segundo plano: ao voltar, renova na hora se já passou da hora
        // (FE-152). As consultas que saírem antes disso esperam a mesma renovação.
        const onVisible = () => {
          if (document.visibilityState !== 'visible') return;
          const due = expiresAt !== null && Date.now() >= expiresAt - REFRESH_MARGIN_MS;
          if (state.status === 'unavailable' || (state.status === 'authenticated' && due)) {
            void retryNow();
          }
        };
        document.addEventListener('visibilitychange', onVisible);
        const unregister = registerSession({
          getAccessToken: () => accessToken,
          refresh: () => {
            // Só é chamado depois de um `TOKEN_EXPIRED`: vale o relógio do servidor.
            expiresAt = Math.min(expiresAt ?? 0, Date.now());
            return refresh();
          },
          clear: () => clearLocal(),
          generation: () => generation,
        });
        detach = () => {
          unsubscribe();
          unregister();
          unwatch();
          window.removeEventListener('online', onOnline);
          document.removeEventListener('visibilitychange', onVisible);
        };
        if (state.status === 'unavailable') schedule(0);
        else scheduleFromExpiry();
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
     * busca o papel em `/v1/me` e avisa as outras abas. Com outra conta aberta, esta toma o lugar dela na
     * aba (FE-172); se `/v1/me` falhar, a que estava aberta continua.
     */
    login: async (res: AuthResponse): Promise<void> => {
      const me = await loadMe(res.access_token);
      await enter(res, me, res.user);
      channel?.post({ type: 'login', account: res.user.id });
    },

    /**
     * Abre outra conta que já tem sessão neste navegador, sem pedir senha (FE-172). Se o servidor recusar ou
     * não responder, lança o erro e a conta aberta continua; sem resposta, no app instalado, abre pelo que
     * aquela conta guardou no aparelho (FE-156).
     */
    switchAccount: async (userId: string): Promise<void> => {
      if (state.status === 'authenticated' && state.user?.id === userId) return;
      // Ela saiu e o servidor ainda não sabe: o cookie vale, mas a pessoa não quis mais.
      if (hasPendingLogout(userId)) throw signedOutError();
      const current = generation;
      try {
        const tokens = await renew(userId);
        const me = await loadMe(tokens.access_token);
        if (current !== generation) throw signedOutError();
        await enter(tokens, me, sessionUser(me));
      } catch (error) {
        if (current !== generation) throw error;
        if (isUnauthorized(error)) {
          void clearSaved(userId);
          throw error;
        }
        const saved = await readSession(userId);
        if (!saved || current !== generation) throw error;
        leave(LOADING);
        bootPromise = Promise.resolve();
        openSaved(saved);
        scheduleRetry(error);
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

    /** Abre outro espaço nesta aba (FE-140). Quem chama é `/trocar-espaco`, com o app desmontado. */
    switchWorkspace: (workspace: MeWorkspace): void => {
      if (state.status !== 'authenticated' || !state.user) return;
      rememberWorkspace(state.user.id, workspace);
      setState({ ...state, ...opened(workspace) });
    },

    /**
     * Confere no servidor os espaços, os papéis e se o aberto ainda é da pessoa (FE-140). Usado depois
     * de criar, arquivar, restaurar e mudar papel, e quando a API diz que o espaço não existe.
     */
    reloadWorkspaces: async (): Promise<WorkspacesReloaded> => {
      const current = generation;
      const me = await loadMe();
      const id = state.workspaceId;
      const active = me.workspaces.find((w) => w.id === id) ?? null;
      const workspace = active ?? (id ? await findArchived(id) : null);
      const fallback =
        me.workspaces.find((w) => w.id === me.default_workspace_id) ?? me.workspaces[0] ?? null;
      if (current === generation && state.workspaceId === id) {
        setState({ ...state, workspaces: me.workspaces, ...(workspace && opened(workspace)) });
      }
      return { current: active ? 'kept' : workspace ? 'archived' : 'lost', fallback };
    },

    /**
     * Sai desta conta (FE-012): chama `POST /v1/auth/logout` (BE-014) e, mesmo se a API falhar, apaga as
     * preferências dela no `localStorage`, limpa a sessão (o `SessionProvider` limpa todo o
     * cache do TanStack Query) e avisa as outras abas. O guarda leva para `/entrar`, e nenhuma outra
     * conta abre sozinha (FE-172).
     * `allSessions` (FE-013) encerra todos os dispositivos desta conta; `allAccounts`, todas as contas deste
     * navegador. Sem resposta do servidor, a saída fica pendente (FE-102).
     */
    logout: async ({
      allSessions = false,
      allAccounts = false,
    }: LogoutOptions = {}): Promise<void> => {
      const userId = state.user?.id ?? (account || null);
      // O navegador às vezes demora a responder, e sair não pode esperar por ele.
      await settledWithin(releaseDevice(allAccounts ? null : userId), RELEASE_TIMEOUT_MS);
      await signOut({ userId, allSessions, allAccounts });
      if (allAccounts) void clearSaved();
      signedOutOf(allAccounts ? null : userId);
    },

    /**
     * A conta foi excluída (FE-114): a mesma limpeza do Sair, sem chamar a API, que já encerrou todas
     * as sessões dela.
     */
    forget: (): void => {
      const userId = state.user?.id ?? (account || null);
      void releaseDevice(userId).catch(() => undefined);
      if (userId) {
        void discardAllOf(userId);
        clearAccountStorage(userId);
        dropPendingLogout(userId);
      } else {
        clearAppStorage();
      }
      forgetAccount(userId);
      signedOutOf(userId);
    },
  };

  return store;
}

/** Sessão do app. Os testes criam stores próprios com `createSessionStore`. */
export const sessionStore = createSessionStore();
