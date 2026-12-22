import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { overruns } from '../lib/overruns';
import type { CycleBudget, CycleBudgets } from '../types';

const cycleBudgetsQuery = (ws: string, cycleId: string) =>
  queryOptions({
    queryKey: keys.cycleBudgets(ws, cycleId),
    queryFn: ({ signal }) =>
      api.get<CycleBudgets>(`${wsPath(ws)}/cycles/${encodeURIComponent(cycleId)}/budgets`, {
        signal,
      }),
  });

/** Gasto contra limite no ciclo (BE-122): passou, perto e tranquilo, nessa ordem. */
export function useCycleBudgets(cycleId: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({ ...cycleBudgetsQuery(ws ?? '', cycleId), enabled: ws !== null });
}

/**
 * Para o aviso depois de salvar um lançamento: chame `watch(ciclo)` antes de salvar e a função que
 * ela devolve depois. Vêm as categorias que passaram do limite com esse lançamento. Só compara com
 * o que a pessoa já tinha visto (o cache); sem isso, ou se a consulta falhar, não avisa.
 */
export function useBudgetWatch() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return (cycleId: string): (() => Promise<CycleBudget[]>) => {
    const query = cycleBudgetsQuery(ws ?? '', cycleId);
    const before = qc.getQueryData(query.queryKey);
    return async () => {
      if (!before) return [];
      try {
        // Salvar já invalidou o ciclo: só busca se o painel aberto não tiver buscado antes.
        const after = await qc.fetchQuery({ ...query, staleTime: Infinity, retry: false });
        return overruns(before.items, after.items);
      } catch {
        return [];
      }
    };
  };
}
