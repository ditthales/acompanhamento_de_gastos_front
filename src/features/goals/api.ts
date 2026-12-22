import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { UpdateGoalBody } from './schemas';
import type { Goal, GoalList } from './types';

/** Reservas do workspace, arquivadas inclusive (BE-124 com `include_archived=true`). */
export function useGoals() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.goals(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<GoalList>(`${wsPath(ws!)}/goals`, { query: { include_archived: true }, signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/**
 * Toda escrita numa reserva invalida a lista, a reserva (pelo prefixo) e os ciclos: o aporte
 * planejado aparece no checklist e no resumo dos não fechados.
 */
export const invalidateGoals = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.goals(ws) }),
    qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
  ]);

/** `PATCH {ws}/goals/{id}` (BE-124), também para restaurar (`{ archived: false }`). */
export function useUpdateGoal() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateGoalBody }) =>
      api.patch<Goal>(`${wsPath(ws!)}/goals/${encodeURIComponent(id)}`, body),
    onSuccess: () => invalidateGoals(qc, ws!),
  });
}

/** `DELETE {ws}/goals/{id}` (BE-124): arquiva. O planejado sai dos ciclos não fechados. */
export function useArchiveGoal() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`${wsPath(ws!)}/goals/${encodeURIComponent(id)}`),
    onSuccess: () => invalidateGoals(qc, ws!),
  });
}
