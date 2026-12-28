import { useMemo, useSyncExternalStore } from 'react';
import { useSession } from '@/features/auth/session';
import { getItems, subscribe, type OutboxItem } from '../lib/outbox';

/** A fila de todas as contas deste aparelho. Só para avisar quem sai de todas (FE-173). */
export const useAllOutbox = () => useSyncExternalStore(subscribe, getItems);

/** Tudo o que a pessoa ainda não conseguiu enviar, de todos os espaços dela. */
export function useMyOutbox(): OutboxItem[] {
  const userId = useSession().user?.id;
  const items = useSyncExternalStore(subscribe, getItems);
  return useMemo(() => items.filter((i) => i.user_id === userId), [items, userId]);
}

/** Os lançamentos do espaço aberto que esperam na fila (FE-157), na ordem em que foram feitos. */
export function useOutbox(): OutboxItem[] {
  const { workspaceId } = useSession();
  const mine = useMyOutbox();
  return useMemo(() => mine.filter((i) => i.workspace_id === workspaceId), [mine, workspaceId]);
}
