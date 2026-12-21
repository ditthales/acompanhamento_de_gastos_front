import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreatePlanBody } from '../schemas';
import type { CreatedInstallmentPlan } from '../types';

/**
 * `POST {ws}/installment-plans` (BE-081). As parcelas nascem nos ciclos que já existem: invalida os
 * planos, a projeção e o saldo por credor (`installments`), os ciclos (faturas, checklist,
 * resumo), as listas de lançamentos e as pessoas (saldos, quando há regra).
 */
export function useCreatePlan() {
  const qc = useQueryClient();
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  return useMutation({
    mutationFn: (body: CreatePlanBody) =>
      api.post<CreatedInstallmentPlan>(`${wsPath(ws)}/installment-plans`, body),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['ws', ws, 'installment-plans'] }),
        qc.invalidateQueries({ queryKey: ['ws', ws, 'installments'] }),
        qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
        qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
        qc.invalidateQueries({ queryKey: keys.people(ws) }),
      ]),
  });
}
