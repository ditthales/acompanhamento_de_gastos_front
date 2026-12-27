import { createStore, get, set, type UseStore } from 'idb-keyval';

/**
 * O número no ícone do app instalado (FE-159). O iPhone mostra desde o 16.4, só com a permissão de
 * notificação; no computador, Chrome e Edge. O Android põe uma bolinha própria e não tem esta função.
 */
export const isBadgeSupported = (): boolean =>
  'setAppBadge' in navigator && 'clearAppBadge' in navigator;

/** Zero apaga. Falha calada: sem permissão, ou fora do app instalado, não há número. */
export async function setBadge(count: number): Promise<void> {
  if (!isBadgeSupported()) return;
  try {
    await (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge());
  } catch {
    // O ícone fica como está.
  }
}

/**
 * O service worker muda o número quando chega um lembrete com o app fechado, mas não lê o `localStorage`:
 * a escolha da pessoa fica também no IndexedDB, só para ele.
 */
const KEY = 'enabled';
let store: UseStore | undefined;
const db = () => (store ??= createStore('tudo-acertado-icone', 'preference'));

export async function allowWorkerBadge(enabled: boolean): Promise<void> {
  try {
    await set(KEY, enabled, db());
  } catch {
    // Sem IndexedDB, o número só muda com o app aberto.
  }
}

/** Chamado no service worker. Na dúvida, não mexe no ícone. */
export async function setBadgeFromWorker(count: number | null): Promise<void> {
  if (count === null) return;
  try {
    if ((await get<boolean>(KEY, db())) !== true) return;
  } catch {
    return;
  }
  await setBadge(count);
}
