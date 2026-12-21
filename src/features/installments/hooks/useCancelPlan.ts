import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CancelledInstallmentPlan } from '../types';
import { invalidatePlans } from './invalidate';

/**
 * `POST {ws}/installment-plans/{id}/cancel` (BE-084): as parcelas a partir de
 * `effective_reference_month` saem dos ciclos abertos e planejados; o plano fica cancelado.
 */
export function useCancelPlan(id: string) {
  const qc = useQueryClient();
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  return useMutation({
    mutationFn: (body: { effective_reference_month: string }) =>
      api.post<CancelledInstallmentPlan>(
        `${wsPath(ws)}/installment-plans/${encodeURIComponent(id)}/cancel`,
        body,
      ),
    onSuccess: () => invalidatePlans(qc, ws),
  });
}
