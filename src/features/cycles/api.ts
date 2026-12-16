import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { Cycle, CycleDetail, CycleList } from './types';

/** Quantos ciclos o seletor do cabeçalho mostra; as setas alcançam os demais (FE-030). */
export const RECENT_CYCLES_LIMIT = 24;

const cyclesPath = (ws: string) => `${wsPath(ws)}/cycles`;
const cyclePath = (ws: string, id: string) => `${cyclesPath(ws)}/${encodeURIComponent(id)}`;

/** Os 24 ciclos mais recentes, mais novo primeiro (BE-050). */
export function useRecentCycles() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.cycles(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<CycleList>(cyclesPath(ws!), { query: { limit: RECENT_CYCLES_LIMIT }, signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/** Um ciclo com `previous_id`/`next_id` (BE-053). `id` nulo não consulta. */
export function useCycle(id: string | null | undefined) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.cycle(ws ?? '', id ?? ''),
    queryFn: ({ signal }) => api.get<CycleDetail>(cyclePath(ws!, id!), { signal }),
    enabled: ws !== null && !!id,
  });
}

/**
 * Reabrir ciclo fechado (BE-057): `closed` → `planned`. Invalida a lista e os detalhes dos
 * ciclos (`keys.cycles` é prefixo de `keys.cycle`) e o workspace.
 */
export function useReopenCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Cycle>(`${cyclePath(ws!, id)}/reopen`),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.cycles(ws!) }),
        qc.invalidateQueries({ queryKey: keys.workspace(ws!), exact: true }),
      ]),
  });
}
