import type { DehydratedState } from '@tanstack/react-query';
import { clear, createStore, delMany, get, keys, set, type UseStore } from 'idb-keyval';
import { SAVED_MAX_AGE_MS } from '@/api/persisted';
import type { MeWorkspace, SessionUser } from '@/features/auth/types';
import { isStandalone } from '@/lib/standalone';
import { readPreference, removePreference, writePreference } from '@/lib/storage';

/**
 * O que fica guardado no aparelho para consultar sem conexão (FE-156, D-042): respostas de leitura já
 * vistas e o mínimo da sessão. Nunca token nem senha. Só no app instalado: no navegador, o computador pode
 * ser emprestado. Sem cifra nossa: a chave ficaria no mesmo lugar, e quem protege é o bloqueio do aparelho.
 * Cada conta logada tem a sua cópia (FE-172), que só sai com ela.
 */
const PREFERENCE = 'save-offline';
const sessionKey = (userId: string) => `session:${userId}`;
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

export const readSession = async (userId: string | null): Promise<SavedSession | undefined> =>
  userId && isSavingEnabled() ? read<SavedSession>(sessionKey(userId)) : undefined;

export const readQueries = (userId: string, workspaceId: string | null) =>
  read<DehydratedState>(queriesKey(userId, workspaceId));

/** Grava a sessão e as consultas juntas, se nada foi apagado desde `since`. */
export async function save(session: SavedSession, queries: DehydratedState, since: number) {
  if (since !== epoch || !isSavingEnabled()) return;
  // Sem o e-mail: nenhuma tela de consulta precisa dele.
  const user = { ...session.user, email: '' };
  await Promise.all([
    write(sessionKey(user.id), { ...session, user }),
    write(queriesKey(user.id, session.workspaceId), queries),
  ]);
}

export const currentEpoch = () => epoch;

/** De quem é cada chave: `session:<conta>` e `queries:<conta>:<espaço>`. */
const ownerOf = (key: string) => key.split(':')[1] ?? '';

async function clearWhere(matches: (userId: string) => boolean): Promise<void> {
  epoch += 1;
  await attempt(async (db) => {
    const all = await keys<string>(db);
    await delMany(
      all.filter((key) => matches(ownerOf(key))),
      db,
    );
  });
}

/** Apaga o que é de uma conta, de todos os espaços. Sem dizer qual, apaga tudo. */
export async function clearSaved(userId?: string): Promise<void> {
  if (userId !== undefined) return clearWhere((id) => id === userId);
  epoch += 1;
  await attempt((db) => clear(db));
}

/** As contas que dá para abrir sem conexão (FE-173), pelo nome. O e-mail não fica guardado. */
export async function savedAccounts(): Promise<Pick<SessionUser, SavedAccountField>[]> {
  if (!isSavingEnabled()) return [];
  const all = (await attempt((db) => keys<string>(db))) ?? [];
  const ids = all.filter((key) => key === sessionKey(ownerOf(key))).map(ownerOf);
  const sessions = await Promise.all(ids.map(readSession));
  return sessions
    .filter((session) => session !== undefined)
    .map(({ user: { id, display_name, email, is_demo } }) => ({
      id,
      display_name,
      email,
      is_demo,
    }));
}
type SavedAccountField = 'id' | 'display_name' | 'email' | 'is_demo';

/** Há algo guardado de outra conta que não esta? */
export async function hasSavedOfOthers(userId: string): Promise<boolean> {
  const all = (await attempt((db) => keys<string>(db))) ?? [];
  return all.some((key) => ownerOf(key) !== userId);
}

/** Guarda só o das contas que o servidor diz que continuam logadas neste aparelho. */
export const keepOnly = (userIds: readonly string[]): Promise<void> =>
  clearWhere((id) => !userIds.includes(id));
