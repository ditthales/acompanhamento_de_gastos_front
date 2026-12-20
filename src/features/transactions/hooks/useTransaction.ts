import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { Transaction, TransactionDetail, UpdateTransactionBody } from '../types';

const txPath = (ws: string, id: string) => `${wsPath(ws)}/transactions/${encodeURIComponent(id)}`;

/**
 * Um lançamento para a edição (BE-072). A chave fica abaixo de `['ws', ws, 'transactions']`, que
 * o `invalidateCycle` invalida.
 */
export function useTransaction(id: string | null) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: [...keys.transactions(ws ?? '', {}), 'detail', id] as const,
    queryFn: ({ signal }) => api.get<TransactionDetail>(txPath(ws!, id!), { signal }),
    enabled: ws !== null && id !== null,
  });
}

/**
 * `PATCH {ws}/transactions/{id}` (BE-073), só com o que mudou. Invalida o ciclo de origem e o de
 * destino (mover de ciclo muda os dois painéis) e as pessoas.
 */
export function useUpdateTransaction() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; fromCycleId: string; body: UpdateTransactionBody }) =>
      api.patch<Transaction>(txPath(ws!, id), body),
    onSuccess: (tx, { fromCycleId }) =>
      Promise.all([
        invalidateCycle(qc, ws!, fromCycleId),
        tx.cycle_id !== fromCycleId ? invalidateCycle(qc, ws!, tx.cycle_id) : null,
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}

/** `DELETE {ws}/transactions/{id}` (BE-074): exclusão suave. */
export function useDeleteTransaction() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; cycleId: string }) => api.delete<void>(txPath(ws!, id)),
    onSuccess: (_, { cycleId }) =>
      Promise.all([
        invalidateCycle(qc, ws!, cycleId),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}

/**
 * "Desfazer" a exclusão: `POST {ws}/transactions/{id}/restore` (BE-077) devolve o mesmo registro
 * (mesmo `id`, partes, regra, recorrente e situação de pagamento).
 */
export function useRestoreTransaction() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Transaction>(`${txPath(ws!, id)}/restore`),
    onSuccess: (tx) =>
      Promise.all([
        invalidateCycle(qc, ws!, tx.cycle_id),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}
