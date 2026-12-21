import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { InstallmentPlanList } from '../types';

export type PlanStateFilter = 'active' | 'not_started' | 'finished' | 'cancelled' | 'all';

export interface PlanFilters {
  /** Mês de referência (`YYYY-MM-01`); sem ele, o servidor usa o do ciclo atual. */
  month?: string;
  state: PlanStateFilter;
  account_id?: string;
}

/**
 * `GET {ws}/installment-plans` (BE-080): a "foto" das prestações no mês. Trocar o filtro mantém a
 * foto anterior na tela até a nova chegar.
 */
export function useInstallmentPlans(filters: PlanFilters) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.plans(ws ?? '', filters),
    queryFn: ({ signal }) =>
      api.get<InstallmentPlanList>(`${wsPath(ws!)}/installment-plans`, {
        query: {
          state: filters.state,
          ...(filters.month ? { month: filters.month } : {}),
          ...(filters.account_id ? { account_id: filters.account_id } : {}),
        },
        signal,
      }),
    enabled: ws !== null,
    placeholderData: keepPreviousData,
  });
}
