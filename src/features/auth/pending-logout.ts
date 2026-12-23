import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import {
  APP_STORAGE_PREFIX,
  clearAppStorage,
  readPreference,
  removePreference,
  writePreference,
} from '@/lib/storage';

/**
 * Saída pendente (FE-102): clicaram em Sair e o servidor não respondeu, então o cookie de sessão
 * continua valendo. A marca fica no `localStorage`, sem dado pessoal, até o `logout` passar ou
 * alguém entrar de novo. Com o armazenamento bloqueado não há marca, e o app só limpa a tela.
 */
interface PendingLogout {
  all_sessions: boolean;
}

const KEY = 'pending-logout';
/** Quem espera a saída (a tela, o boot, o login) não fica preso a um servidor que não responde. */
export const LOGOUT_TIMEOUT_MS = 5_000;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const readPending = () => readPreference<PendingLogout>(KEY);

export const hasPendingLogout = (): boolean => readPending() !== null;

function clearPending() {
  if (!hasPendingLogout()) return;
  removePreference(KEY);
  notify();
}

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
async function sendLogout(allSessions: boolean): Promise<boolean> {
  try {
    await api.post('/v1/auth/logout', allSessions ? { all_sessions: true } : undefined, {
      signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS),
    });
    return true;
  } catch (error) {
    if (!isApiError(error) || error.code === 'NETWORK') return false;
    return error.status !== 429 && error.status < 500;
  }
}

async function sendPending(): Promise<void> {
  const pending = readPending();
  if (pending && (await sendLogout(pending.all_sessions))) clearPending();
}

/** Sai, apaga as preferências do app e, se o servidor não respondeu, deixa a marca. */
export function signOut(allSessions: boolean): Promise<void> {
  return exclusively(async () => {
    const all = allSessions || (readPending()?.all_sessions ?? false);
    const done = await sendLogout(all);
    clearAppStorage();
    if (!done) writePreference(KEY, { all_sessions: all } satisfies PendingLogout);
    notify();
  });
}

let flushing: Promise<void> | null = null;

/** Tenta de novo a saída pendente, uma tentativa por vez. Sem marca, não faz nada. */
export function flushPendingLogout(): Promise<void> {
  if (!hasPendingLogout()) return Promise.resolve();
  flushing ??= exclusively(sendPending).finally(() => {
    flushing = null;
  });
  return flushing;
}

/**
 * Envolve o pedido que cria uma sessão (login, cadastro). Tenta antes a saída pendente; se der
 * certo entrar, a marca some de qualquer jeito, porque o cookie agora é da sessão nova.
 */
export function signInOverPending<T>(request: () => Promise<T>): Promise<T> {
  return exclusively(async () => {
    await sendPending();
    const result = await request();
    clearPending();
    return result;
  });
}
