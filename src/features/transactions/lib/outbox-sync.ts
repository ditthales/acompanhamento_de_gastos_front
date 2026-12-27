import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { wsPath } from '@/features/workspace/api';
import { toFullUpdateBody } from '../schemas';
import {
  getItems,
  isDuplicate,
  isHeld,
  outcomeOf,
  refused,
  reload,
  sameContent,
  subscribe,
  update,
  type OutboxItem,
} from './outbox';

/** Sem sinal, o pedido pode ficar pendurado por minutos. Repetir é seguro, então não espera tanto. */
export const SEND_TIMEOUT_MS = 10_000;
/** Espera entre as tentativas quando o servidor não responde. A última se repete. */
export const SEND_RETRY_MS = [15_000, 30_000, 60_000, 300_000] as const;

/**
 * Grava no servidor. `first`: é a primeira tentativa deste `id`. Nas outras, ele pode já estar gravado, com a
 * resposta perdida no caminho. O servidor confere as regras antes do `id`: se o ciclo fechou depois, ele
 * recusa em vez de dizer que já existe, e por isso a recusa é conferida. Já gravado e corrigido depois
 * daquela tentativa, manda a correção: senão, ela se perderia.
 */
export async function post(item: OutboxItem, { first = false } = {}): Promise<void> {
  const path = `${wsPath(item.workspace_id)}/transactions`;
  const own = `${path}/${encodeURIComponent(item.id)}`;
  const options = () => ({ signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  try {
    await api.post(path, item.body, options());
  } catch (error) {
    if (first || outcomeOf(error) === 'later') throw error;
    if (!isDuplicate(error)) {
      await api.get(own, options()).catch((cause: unknown) => {
        throw outcomeOf(cause) === 'later' ? cause : error;
      });
    }
    if (item.edited) await api.patch(own, toFullUpdateBody(item.body), options());
  }
}

/** Só uma janela envia por vez. `null` se outra já está enviando. */
async function alone<T>(task: () => Promise<T>): Promise<T | null> {
  const locks = navigator.locks as LockManager | undefined;
  if (!locks) return task();
  let started = false;
  try {
    return await locks.request('outbox', { ifAvailable: true }, (lock) => {
      if (!lock) return null;
      started = true;
      return task();
    });
  } catch (error) {
    if (started) throw error;
    return task();
  }
}

export interface SendResult {
  sent: OutboxItem[];
  refused: OutboxItem[];
  /** Parou antes do fim: o servidor não respondeu, ou pediu para esperar. */
  stopped: boolean;
  retryAfterMs: number;
}

/** Envia um por um, na ordem em que foram feitos. Um recusado não segura os outros. */
export async function sendAll(userId: string, isActive: () => boolean): Promise<SendResult> {
  const result: SendResult = { sent: [], refused: [], stopped: false, retryAfterMs: 0 };
  const tried = new Set<string>();
  while (isActive()) {
    // Relê a cada vez: enquanto um vai, a pessoa pode lançar, corrigir ou descartar outro.
    const item = (await reload()).find(
      (i) => i.user_id === userId && i.status === 'waiting' && !isHeld(i.id) && !tried.has(i.id),
    );
    if (!item) break;
    tried.add(item.id);
    let error: unknown;
    try {
      await post(item);
    } catch (cause) {
      error = cause;
    }
    const outcome = error === undefined ? 'sent' : outcomeOf(error);
    if (outcome === 'later') {
      result.stopped = true;
      result.retryAfterMs = isApiError(error) ? (error.retryAfter ?? 0) * 1000 : 0;
      break;
    }
    if (outcome === 'sent') {
      // Corrigido em outra janela durante o envio: fica, e a correção vai na próxima vez.
      await update(item.id, (now) => (sameContent(now, item) ? null : { ...now, edited: true }));
      result.sent.push(item);
    } else if (isApiError(error)) {
      const reason = error;
      await update(item.id, (now) => (sameContent(now, item) ? refused(now, reason) : now));
      result.refused.push(item);
    }
  }
  return result;
}

export interface OutboxSyncOptions {
  userId: string;
  onResult: (result: SendResult) => void;
}

/**
 * Envia ao começar, ao voltar para o app, quando a rede volta e, com o servidor fora do ar, de tempos em
 * tempos. Roda na página, e não no service worker: o token só existe aqui, e o iPhone não envia em segundo
 * plano.
 */
export function createOutboxSync({ userId, onResult }: OutboxSyncOptions) {
  let active = true;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let notBefore = 0;

  const hasWaiting = () =>
    getItems().some((i) => i.user_id === userId && i.status === 'waiting' && !isHeld(i.id));

  const schedule = () => {
    if (!active || running || timer !== undefined || !hasWaiting()) return;
    const wait = SEND_RETRY_MS[Math.min(failures, SEND_RETRY_MS.length - 1)]!;
    timer = setTimeout(
      () => {
        timer = undefined;
        void run();
      },
      Math.max(wait, notBefore - Date.now()),
    );
  };

  const run = (): Promise<void> => {
    if (!active) return Promise.resolve();
    clearTimeout(timer);
    timer = undefined;
    running ??= alone(() => sendAll(userId, () => active))
      .then((result) => {
        if (!result || !active) return;
        failures = result.stopped ? failures + 1 : 0;
        notBefore = Date.now() + result.retryAfterMs;
        if (result.sent.length > 0 || result.refused.length > 0) onResult(result);
      })
      .finally(() => {
        running = null;
        schedule();
      });
    return running;
  };

  /** Voltar para o app várias vezes não pode furar a espera que o servidor pediu. */
  const automatic = () => {
    if (Date.now() >= notBefore) void run();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') automatic();
  };

  const unsubscribe = subscribe(schedule);
  window.addEventListener('online', automatic);
  document.addEventListener('visibilitychange', onVisible);
  automatic();

  return {
    run,
    stop() {
      active = false;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('online', automatic);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}

export type OutboxSync = ReturnType<typeof createOutboxSync>;
