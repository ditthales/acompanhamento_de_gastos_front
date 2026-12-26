import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { periodProblem, toReportQuery, type CompareParams } from '../lib/compare-params';
import type { CycleComparison } from '../types';

/**
 * Vários ciclos lado a lado (BE-161). A chave fica abaixo de `keys.cycles`, então toda escrita que
 * invalida os ciclos refaz a comparação. Ao mudar um controle, a anterior fica na tela até a nova.
 */
export function useCyclesReport(params: Omit<CompareParams, 'category'>) {
  const { workspaceId: ws } = useSession();
  const query = toReportQuery(params);
  return useQuery({
    queryKey: keys.comparison(ws ?? '', query),
    queryFn: ({ signal }) =>
      api.get<CycleComparison>(`${wsPath(ws!)}/reports/cycles`, { query, signal }),
    placeholderData: keepPreviousData,
    enabled: ws !== null && periodProblem(params.period) === null,
  });
}
