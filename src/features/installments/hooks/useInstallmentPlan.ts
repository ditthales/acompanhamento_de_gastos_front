import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { InstallmentPlanDetail } from '../types';

/**
 * `GET {ws}/installment-plans/{id}` (BE-082): o plano visto do mês do ciclo atual e todas as
 * parcelas, da 1ª à última. A chave fica sob `installment-plans`, então toda mutação de plano
 * também atualiza o detalhe.
 */
export function useInstallmentPlan(id: string | undefined) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.plan(ws ?? '', id ?? ''),
    queryFn: ({ signal }) =>
      api.get<InstallmentPlanDetail>(
        `${wsPath(ws!)}/installment-plans/${encodeURIComponent(id!)}`,
        { signal },
      ),
    enabled: ws !== null && !!id,
  });
}
