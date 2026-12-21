import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { InstallmentsByAccount } from '../types';

export interface ByAccountFilters {
  /** Mês de referência (`YYYY-MM-01`); sem ele, o servidor usa o do ciclo atual. */
  month?: string;
  /** Só os planos com até N parcelas restantes depois da atual. */
  max_remaining?: number;
}

/**
 * `GET {ws}/installments/by-account` (BE-086): "pra quitar" e "por mês" de cada cartão, loja ou
 * empréstimo, sobre os planos em andamento no mês.
 */
export function useInstallmentsByAccount(filters: ByAccountFilters) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.byAccount(ws ?? '', filters),
    queryFn: ({ signal }) =>
      api.get<InstallmentsByAccount>(`${wsPath(ws!)}/installments/by-account`, {
        query: {
          ...(filters.month ? { month: filters.month } : {}),
          ...(filters.max_remaining !== undefined ? { max_remaining: filters.max_remaining } : {}),
        },
        signal,
      }),
    enabled: ws !== null,
    placeholderData: keepPreviousData,
  });
}
