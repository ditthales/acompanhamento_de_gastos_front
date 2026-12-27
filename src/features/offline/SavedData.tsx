import {
  dehydrate,
  hydrate,
  useQueryClient,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { SAVED_MAX_AGE_MS, shouldSave } from '@/api/persisted';
import { useSession } from '@/features/auth/session';
import { isStandalone } from '@/lib/standalone';
import { currentEpoch, readQueries, save, type SavedSession } from './storage';

/** Uma tela dispara várias respostas juntas: espera elas assentarem para gravar uma vez. */
export const SAVE_DELAY_MS = 1_000;
/** O IndexedDB do iPhone às vezes não responde ao abrir: o app não pode ficar esperando por ele. */
const RESTORE_TIMEOUT_MS = 1_500;

async function restore(client: QueryClient, userId: string, workspaceId: string | null) {
  const timeout = new Promise<undefined>((resolve) => setTimeout(resolve, RESTORE_TIMEOUT_MS));
  const state = await Promise.race([readQueries(userId, workspaceId), timeout]);
  if (!state) return;
  hydrate(client, {
    ...state,
    queries: state.queries.filter((q) => Date.now() - q.state.dataUpdatedAt < SAVED_MAX_AGE_MS),
  });
}

function keepSaving(client: QueryClient, session: SavedSession): () => void {
  const ofThisSpace = ({ queryKey }: Query) =>
    queryKey[0] !== 'ws' || queryKey[1] === session.workspaceId;
  let since = currentEpoch();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    timer = undefined;
    const queries = dehydrate(client, {
      shouldDehydrateQuery: (query) => ofThisSpace(query) && shouldSave(query),
      shouldDehydrateMutation: () => false,
    });
    void save(session, queries, since);
  };
  const schedule = () => {
    if (timer !== undefined) return;
    since = currentEpoch();
    timer = setTimeout(write, SAVE_DELAY_MS);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') schedule();
  });
  // O sistema pode encerrar o app em segundo plano sem avisar de novo.
  const onHide = () => {
    if (document.visibilityState !== 'hidden' || timer === undefined) return;
    clearTimeout(timer);
    write();
  };
  document.addEventListener('visibilitychange', onHide);
  schedule();
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onHide);
    clearTimeout(timer);
  };
}

/**
 * Liga o cache das consultas ao que está guardado no aparelho (FE-156). `false` enquanto lê o que há do
 * espaço aberto: as telas só montam depois, para não mostrar um erro antes dos dados.
 */
export function useSavedData(): boolean {
  const client = useQueryClient();
  const { user, workspaceId, workspaces } = useSession();
  // A opção em Configurações é conferida a cada gravação.
  const [enabled] = useState(isStandalone);
  const wanted = enabled && user ? `${user.id}:${workspaceId}` : null;
  const [restored, setRestored] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    // Sem isto, o que a pessoa viu há mais de 5 minutos sairia da memória e, junto, do aparelho.
    client.setQueryDefaults(['ws'], { gcTime: SAVED_MAX_AGE_MS });
    client.setQueryDefaults(['debts'], { gcTime: SAVED_MAX_AGE_MS });
    // Pede ao navegador para não apagar por falta de espaço. Se ele recusar, o app só abre vazio.
    void navigator.storage?.persist?.().catch(() => false);
  }, [enabled, client]);

  const userId = user?.id;
  useEffect(() => {
    if (!wanted || !userId) return;
    let current = true;
    void restore(client, userId, workspaceId).finally(() => {
      if (current) setRestored(wanted);
    });
    return () => {
      current = false;
    };
  }, [client, wanted, userId, workspaceId]);

  const ready = wanted === null || restored === wanted;
  useEffect(() => {
    if (!ready || !wanted || !user) return;
    return keepSaving(client, { user, workspaces, workspaceId });
  }, [client, ready, wanted, user, workspaces, workspaceId]);

  return ready;
}
