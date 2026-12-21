import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { InstallmentProjection } from '../types';

export interface ProjectionFilters {
  /** Primeiro mês (`YYYY-MM-01`); sem ele, o servidor usa o do ciclo atual. */
  from?: string;
  months: number;
}

/**
 * `GET {ws}/installments/projection` (BE-085): quanto se paga de parcelas em cada mês e quanto
 * alivia porque algum plano termina. Trocar o período mantém a projeção anterior na tela.
 */
export function useProjection(filters: ProjectionFilters) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.projection(ws ?? '', filters),
    queryFn: ({ signal }) =>
      api.get<InstallmentProjection>(`${wsPath(ws!)}/installments/projection`, {
        query: { months: filters.months, ...(filters.from ? { from: filters.from } : {}) },
        signal,
      }),
    enabled: ws !== null,
    placeholderData: keepPreviousData,
  });
}
