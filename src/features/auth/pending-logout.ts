import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import {
  APP_STORAGE_PREFIX,
  clearAccountStorage,
  clearAppStorage,
  readPreference,
  removePreference,
  writePreference,
} from '@/lib/storage';
import { forgetAccount } from './account-choice';
import type { AuthResponse } from './types';

/**
 * Saída pendente (FE-102): clicaram em Sair e o servidor não respondeu, então o cookie de sessão
 * continua valendo. A marca fica no `localStorage`, só com o id da conta (FE-172), até o `logout` passar ou
 * a mesma conta entrar de novo. Com o armazenamento bloqueado não há marca, e o app só limpa a tela.
 */
interface PendingLogout {
  /** Ausente nas marcas de antes de haver várias contas, e em `all_accounts`: valem para qualquer uma. */
  user_id?: string;
  all_sessions?: boolean;
  all_accounts?: boolean;
}

const KEY = 'pending-logout';
/** Quem espera a saída (a tela, o boot, o login) não fica preso a um servidor que não responde. */
export const LOGOUT_TIMEOUT_MS = 5_000;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function readPending(): PendingLogout[] {
  const saved = readPreference<PendingLogout | PendingLogout[]>(KEY);
  if (saved === null) return [];
  return Array.isArray(saved) ? saved : [saved];
}

function writePending(pending: PendingLogout[]) {
  if (pending.length === 0) removePreference(KEY);
  else writePreference(KEY, pending);
  notify();
}

const isAbout = (mark: PendingLogout, userId: string) =>
  mark.user_id === undefined || mark.user_id === userId;

/** Falta avisar o servidor que esta conta saiu? Sem dizer qual, responde por todas. */
export const hasPendingLogout = (userId?: string | null): boolean =>
  readPending().some((mark) => !userId || isAbout(mark, userId));

/** Avisa quando a marca muda, nesta aba ou em outra. */
export function onPendingLogoutChange(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === APP_STORAGE_PREFIX + KEY) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

let queue: Promise<unknown> = Promise.resolve();

function inThisTab<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Sair e entrar mexem no mesmo cookie: um por vez, para a resposta de uma saída atrasada não apagar
 * o cookie de quem acabou de entrar. Vale entre abas quando o navegador tem Web Locks.
 */
async function exclusively<T>(task: () => Promise<T>): Promise<T> {
  const locks = navigator.locks as LockManager | undefined;
  if (!locks) return inThisTab(task);
  let started = false;
  try {
    return await locks.request('session-cookie', () => {
      started = true;
      return task();
    });
  } catch (error) {
    // Com o armazenamento bloqueado, o navegador também pode negar a trava.
    if (started) throw error;
    return inThisTab(task);
  }
}

/** `POST /v1/auth/logout` (BE-014). `false` se vale tentar de novo; `401` conta como feito. */
async function sendLogout(body: PendingLogout): Promise<boolean> {
  try {
    await api.post('/v1/auth/logout', body, { signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS) });
    return true;
  } catch (error) {
    if (!isApiError(error) || error.code === 'NETWORK') return false;
    return error.status !== 429 && error.status < 500;
  }
}

async function sendPending(): Promise<void> {
  const pending = readPending();
  if (pending.length === 0) return;
  const done = await Promise.all(pending.map(sendLogout));
  if (done.includes(true)) writePending(pending.filter((_, i) => !done[i]));
}

export interface SignOutTarget {
  /** `null`: ninguém sabe que conta estava aberta. Vale a que o servidor escolher. */
  userId: string | null;
  allSessions: boolean;
  allAccounts: boolean;
}

/**
 * Sai de uma conta, ou de todas, e apaga o que era dela neste navegador. Se o servidor não respondeu, deixa
 * a marca. As outras contas continuam como estavam.
 */
export function signOut({ userId, allSessions, allAccounts }: SignOutTarget): Promise<void> {
  return exclusively(async () => {
    const mine = (mark: PendingLogout) => allAccounts || mark.user_id === (userId ?? undefined);
    const every = allSessions || readPending().some((m) => mine(m) && m.all_sessions);
    const body: PendingLogout = allAccounts
      ? { all_accounts: true }
      : { ...(userId && { user_id: userId }), ...(every && { all_sessions: true }) };
    const done = await sendLogout(body);
    const others = readPending().filter((mark) => !mine(mark));
    if (allAccounts || !userId) clearAppStorage();
    else clearAccountStorage(userId);
    forgetAccount(allAccounts ? null : userId);
    writePending(done ? others : [...others, body]);
  });
}

let flushing: Promise<void> | null = null;

/** Tenta de novo as saídas pendentes, uma tentativa por vez. Sem marca, não faz nada. */
export function flushPendingLogout(): Promise<void> {
  if (!hasPendingLogout()) return Promise.resolve();
  flushing ??= exclusively(sendPending).finally(() => {
    flushing = null;
  });
  return flushing;
}

/** A conta tem uma sessão nova, ou não tem mais nenhuma: a saída que faltava não vale mais. */
export function dropPendingLogout(userId: string): void {
  const pending = readPending();
  const others = pending.filter((mark) => !isAbout(mark, userId));
  if (others.length !== pending.length) writePending(others);
}

/**
 * Envolve o pedido que cria uma sessão (login, cadastro). Tenta antes a saída pendente; se der
 * certo entrar, a marca dessa conta some de qualquer jeito, porque o cookie agora é da sessão nova.
 */
export function signInOverPending(request: () => Promise<AuthResponse>): Promise<AuthResponse> {
  return exclusively(async () => {
    await sendPending();
    const result = await request();
    dropPendingLogout(result.user.id);
    return result;
  });
}
