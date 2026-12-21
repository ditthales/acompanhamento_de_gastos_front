import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreatePlanBody } from '../schemas';
import type { CreatedInstallmentPlan } from '../types';
import { invalidatePlans } from './invalidate';

/** `POST {ws}/installment-plans` (BE-081). As parcelas nascem nos ciclos que já existem. */
export function useCreatePlan() {
  const qc = useQueryClient();
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  return useMutation({
    mutationFn: (body: CreatePlanBody) =>
      api.post<CreatedInstallmentPlan>(`${wsPath(ws)}/installment-plans`, body),
    onSuccess: () => invalidatePlans(qc, ws),
  });
}
