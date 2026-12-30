import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateGoalBody, UpdateGoalBody } from './schemas';
import type { Goal, GoalList, GoalMovementList } from './types';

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

/** Uma reserva, arquivada ou não (BE-124). */
export function useGoal(id: string | null | undefined) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.goal(ws ?? '', id ?? ''),
    queryFn: ({ signal }) =>
      api.get<Goal>(`${wsPath(ws!)}/goals/${encodeURIComponent(id!)}`, { signal }),
    enabled: ws !== null && !!id,
  });
}

const MOVEMENTS_PAGE = 20;

/** Aportes, retiradas e ajustes da reserva, do mais novo para o mais antigo, em páginas (BE-125). */
export function useGoalMovements(goalId: string) {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: keys.goalMovements(ws ?? '', goalId),
    queryFn: ({ pageParam, signal }) =>
      api.get<GoalMovementList>(`${wsPath(ws!)}/goals/${encodeURIComponent(goalId)}/movements`, {
        query: { limit: MOVEMENTS_PAGE, cursor: pageParam ?? undefined },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: ws !== null,
    select: (data) => data.pages.flatMap((page) => page.items),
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

/** `POST {ws}/goals` (BE-124). */
export function useCreateGoal() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGoalBody) => api.post<Goal>(`${wsPath(ws!)}/goals`, body),
    onSuccess: () => invalidateGoals(qc, ws!),
  });
}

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

/** `PUT {ws}/goals/{id}/balance` (BE-215): a diferença para o saldo vira um ajuste, fora do ciclo. */
export function useAdjustGoalBalance(goalId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (balance_cents: number) =>
      api.put<Goal>(`${wsPath(ws!)}/goals/${encodeURIComponent(goalId)}/balance`, {
        balance_cents,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.goals(ws!) }),
  });
}

/** `DELETE {ws}/goal-movements/{id}` (BE-125): apaga um movimento lançado errado. */
export function useDeleteGoalMovement() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<void>(`${wsPath(ws!)}/goal-movements/${encodeURIComponent(id)}`),
    onSuccess: () => invalidateGoals(qc, ws!),
  });
}
