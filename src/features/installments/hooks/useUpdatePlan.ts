import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { UpdatePlanBody } from '../schemas';
import type { UpdatedInstallmentPlan } from '../types';
import { invalidatePlans } from './invalidate';

/**
 * `PATCH {ws}/installment-plans/{id}` (BE-083): só os campos enviados mudam; o servidor
 * sincroniza as parcelas dos ciclos abertos e planejados e devolve os contadores.
 */
export function useUpdatePlan(id: string) {
  const qc = useQueryClient();
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  return useMutation({
    mutationFn: (body: UpdatePlanBody) =>
      api.patch<UpdatedInstallmentPlan>(
        `${wsPath(ws)}/installment-plans/${encodeURIComponent(id)}`,
        body,
      ),
    onSuccess: () => invalidatePlans(qc, ws),
  });
}
