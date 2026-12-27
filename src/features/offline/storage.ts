import type { DehydratedState } from '@tanstack/react-query';
import { clear, createStore, get, set, type UseStore } from 'idb-keyval';
import { SAVED_MAX_AGE_MS } from '@/api/persisted';
import type { MeWorkspace, SessionUser } from '@/features/auth/types';
import { isStandalone } from '@/lib/standalone';
import { readPreference, removePreference, writePreference } from '@/lib/storage';

/**
 * O que fica guardado no aparelho para consultar sem conexão (FE-156, D-042): respostas de leitura já
 * vistas e o mínimo da sessão. Nunca token nem senha. Só no app instalado: no navegador, o computador pode
 * ser emprestado. Sem cifra nossa: a chave ficaria no mesmo lugar, e quem protege é o bloqueio do aparelho.
 */
const PREFERENCE = 'save-offline';
const SESSION_KEY = 'session';
const queriesKey = (userId: string, workspaceId: string | null) =>
  `queries:${userId}:${workspaceId ?? ''}`;

export interface SavedSession {
  user: SessionUser;
  workspaces: MeWorkspace[];
  workspaceId: string | null;
}
interface Saved<T> {
  value: T;
  savedAt: number;
  /** Outra versão do app pode esperar outro formato. */
  version: string;
}

let store: UseStore | undefined;
/** Muda a cada limpeza, para uma gravação atrasada não trazer de volta o que foi apagado. */
let epoch = 0;

/** Sem IndexedDB, ou com ele bloqueado, o app só não guarda nada. */
async function attempt<T>(task: (db: UseStore) => Promise<T>): Promise<T | undefined> {
  try {
    return await task((store ??= createStore('tudo-acertado', 'saved')));
  } catch {
    return undefined;
  }
}

async function read<T>(key: string): Promise<T | undefined> {
  const saved = await attempt((db) => get<Saved<T>>(key, db));
  if (!saved || saved.version !== import.meta.env.APP_VERSION) return undefined;
  return Date.now() - saved.savedAt < SAVED_MAX_AGE_MS ? saved.value : undefined;
}

const write = <T>(key: string, value: T) =>
  attempt((db) =>
    set(
      key,
      { value, savedAt: Date.now(), version: import.meta.env.APP_VERSION } satisfies Saved<T>,
      db,
    ),
  );

export const isSavingEnabled = (): boolean =>
  isStandalone() && readPreference<boolean>(PREFERENCE) !== false;

/** Só um `false` fica anotado: ligado é o padrão do app instalado. */
export async function setSavingEnabled(enabled: boolean): Promise<void> {
  if (enabled) return removePreference(PREFERENCE);
  writePreference(PREFERENCE, false);
  await clearSaved();
}

export const readSession = async (): Promise<SavedSession | undefined> =>
  isSavingEnabled() ? read<SavedSession>(SESSION_KEY) : undefined;

export const readQueries = (userId: string, workspaceId: string | null) =>
  read<DehydratedState>(queriesKey(userId, workspaceId));

/** Grava a sessão e as consultas juntas, se nada foi apagado desde `since`. */
export async function save(session: SavedSession, queries: DehydratedState, since: number) {
  if (since !== epoch || !isSavingEnabled()) return;
  // Sem o e-mail: nenhuma tela de consulta precisa dele.
  const user = { ...session.user, email: '' };
  await Promise.all([
    write(SESSION_KEY, { ...session, user }),
    write(queriesKey(user.id, session.workspaceId), queries),
  ]);
}

export const currentEpoch = () => epoch;

/** Apaga tudo, de todos os espaços. */
export async function clearSaved(): Promise<void> {
  epoch += 1;
  await attempt((db) => clear(db));
}
