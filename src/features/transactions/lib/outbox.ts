import { createStore, entries, promisifyRequest, type UseStore } from 'idb-keyval';
import { ApiError, isApiError, type ApiErrorInit } from '@/api/errors';
import type { CreateTransactionBody } from '../schemas';

/**
 * Fila dos lançamentos feitos sem conexão (FE-157, D-043). Fica no IndexedDB, em um banco separado do que
 * se guarda para consultar: uma sessão vencida apaga aquele, e a fila espera a mesma pessoa entrar de novo.
 * Aqui ficam os dados e as regras; quem envia é `outbox-sync.ts`.
 */
export interface OutboxItem {
  /** O `id` do lançamento: repetir o envio nunca cria outro (`409 DUPLICATE_ID`). */
  id: string;
  user_id: string;
  workspace_id: string;
  body: CreateTransactionBody;
  created_at: number;
  /** `review`: o servidor recusou, e só a pessoa pode resolver. */
  status: 'waiting' | 'review';
  error: ApiErrorInit | null;
  /** Mudou depois de ter sido tentado: se o servidor já tinha gravado, falta mandar a correção. */
  edited: boolean;
}

export type Outcome = 'sent' | 'later' | 'review';

/** O servidor não chegou a responder: a rede caiu, demorou demais ou quem respondeu foi outro no caminho. */
export const isNoAnswer = (error: unknown): boolean =>
  !isApiError(error) || error.code === 'NETWORK' || error.code === 'NOT_SAVED';

export const isDuplicate = (error: unknown): boolean =>
  isApiError(error) && error.status === 409 && error.code === 'DUPLICATE_ID';

/** O que fazer com um lançamento da fila depois da resposta do servidor. */
export function outcomeOf(error: unknown): Outcome {
  if (isDuplicate(error)) return 'sent';
  if (isNoAnswer(error) || !isApiError(error)) return 'later';
  const passing = [401, 408, 429].includes(error.status) || error.status >= 500;
  return passing ? 'later' : 'review';
}

export const refused = (item: OutboxItem, error: ApiError): OutboxItem => ({
  ...item,
  status: 'review',
  error: {
    status: error.status,
    code: error.code,
    message: error.message,
    details: error.details,
  },
});

const inOrder = (a: OutboxItem, b: OutboxItem) =>
  a.created_at - b.created_at || a.id.localeCompare(b.id);

export const sameContent = (a: OutboxItem, b: OutboxItem) =>
  JSON.stringify(a.body) === JSON.stringify(b.body);

let store: UseStore | undefined;
const db = () => (store ??= createStore('tudo-acertado-envios', 'transactions'));

/** O que está na fila, como esta janela viu por último. */
let items: readonly OutboxItem[] = [];
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

export const getItems = () => items;
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Lê a fila do aparelho. Sem IndexedDB, ela é sempre vazia. */
export async function reload(): Promise<readonly OutboxItem[]> {
  try {
    const all = await entries<string, OutboxItem>(db());
    items = all.map(([, item]) => item).sort(inOrder);
  } catch {
    items = [];
  }
  listeners.forEach((listener) => listener());
  return items;
}

async function changed() {
  await reload();
  channel?.postMessage('changed');
}

/** Acompanha o que outra janela do app faz na fila. */
export function watchOutbox(): () => void {
  void reload();
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const own = new BroadcastChannel('outbox');
  channel = own;
  own.onmessage = () => void reload();
  return () => {
    own.close();
    if (channel === own) channel = null;
  };
}

/** `false` se o aparelho não deixou guardar: quem chama não pode dizer que guardou. */
export async function put(item: OutboxItem): Promise<boolean> {
  try {
    await db()('readwrite', (s) => {
      s.put(item, item.id);
      return promisifyRequest(s.transaction);
    });
  } catch {
    return false;
  }
  await changed();
  return true;
}

/**
 * Muda ou tira (`null`) um item na mesma transação em que o lê, para não trazer de volta o que outra
 * janela tirou. `change` recebe o que está gravado agora. Devolve o que estava lá.
 */
export async function update(
  id: string,
  change: (current: OutboxItem) => OutboxItem | null,
): Promise<OutboxItem | undefined> {
  let before: OutboxItem | undefined;
  try {
    await db()('readwrite', (s) => {
      const request = s.get(id) as IDBRequest<OutboxItem | undefined>;
      request.onsuccess = () => {
        before = request.result;
        if (!before) return;
        const next = change(before);
        if (next) s.put(next, id);
        else s.delete(id);
      };
      return promisifyRequest(s.transaction);
    });
  } catch {
    return undefined;
  }
  await changed();
  return before;
}

export const discard = (id: string) => update(id, () => null);

/** A pessoa escolheu sair ou excluiu a conta. A fila de outra conta neste aparelho continua. */
export async function discardAllOf(userId: string): Promise<void> {
  for (const item of await reload()) if (item.user_id === userId) await discard(item.id);
}

/** Abertos para corrigir nesta janela: não vão enquanto a pessoa mexe neles. */
const held = new Set<string>();
export const isHeld = (id: string) => held.has(id);
export function hold(id: string): () => void {
  held.add(id);
  return () => {
    held.delete(id);
    // Quem envia escuta as mudanças: agora este pode ir.
    listeners.forEach((listener) => listener());
  };
}
