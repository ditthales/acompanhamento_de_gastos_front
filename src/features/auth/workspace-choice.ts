import { api } from '@/api/client';
import { readPreference, removePreference, writePreference } from '@/lib/storage';
import type { MeResponse, MeWorkspace } from './types';

/**
 * Que espaço abrir (FE-140). A escolha da aba vale para ela até fechar, então duas abas podem ficar
 * em espaços diferentes; a do aparelho vale para as abas novas. Sem nenhuma das duas, vale o padrão da
 * pessoa. As chaves levam o id do usuário, para a escolha de um não servir ao outro.
 */
const key = (userId: string) => `workspace:${userId}`;

export const keepInTab = (userId: string, workspace: MeWorkspace) =>
  writePreference(key(userId), workspace.id, 'tab');

export function rememberWorkspace(userId: string, workspace: MeWorkspace): void {
  keepInTab(userId, workspace);
  // Um arquivado é aberto para consultar uma vez, não para começar por ele no dia seguinte.
  if (!workspace.archived_at) writePreference(key(userId), workspace.id);
}

/** Trocar o padrão vale mais que a última escolha deste aparelho. */
export const forgetDeviceWorkspace = (userId: string) => removePreference(key(userId));

/** Todos os espaços da pessoa, com os arquivados (BE-180). */
export async function fetchAllWorkspaces(signal?: AbortSignal): Promise<MeWorkspace[]> {
  const list = await api.get<{ items: MeWorkspace[] }>('/v1/workspaces?include_archived=true', {
    signal,
  });
  return list.items;
}

/** O espaço, se está arquivado e ainda é da pessoa. Sem resposta do servidor, `null`. */
export async function findArchived(id: string): Promise<MeWorkspace | null> {
  try {
    const all = await fetchAllWorkspaces(AbortSignal.timeout(8_000));
    return all.find((w) => w.id === id && w.archived_at !== null) ?? null;
  } catch {
    return null;
  }
}

/** O espaço para começar: o desta aba, o último deste aparelho ou o padrão. */
export async function chooseWorkspace(me: MeResponse): Promise<MeWorkspace | null> {
  const active = (id: string | null) => me.workspaces.find((w) => w.id === id) ?? null;
  const tab = readPreference<string>(key(me.id), 'tab');
  const chosen = active(tab) ?? (tab ? await findArchived(tab) : null);
  return (
    chosen ??
    active(readPreference<string>(key(me.id))) ??
    active(me.default_workspace_id) ??
    me.workspaces[0] ??
    null
  );
}
