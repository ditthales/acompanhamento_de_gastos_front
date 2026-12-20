import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateTransactionBody } from '../schemas';
import type { Transaction } from '../types';

/**
 * `POST {ws}/transactions` (BE-071). Invalida o ciclo do lançamento (resumo, checklist, gráficos,
 * faturas e listas) e as pessoas (saldos).
 */
export function useCreateTransaction() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTransactionBody) =>
      api.post<Transaction>(`${wsPath(ws!)}/transactions`, body),
    onSuccess: (tx) =>
      Promise.all([
        invalidateCycle(qc, ws!, tx.cycle_id),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}
