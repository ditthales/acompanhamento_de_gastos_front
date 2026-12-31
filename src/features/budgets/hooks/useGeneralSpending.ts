import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { TransactionList } from '@/features/transactions/types';
import { wsPath } from '@/features/workspace/api';
import { GENERAL_BUDGET } from '../types';

/**
 * A minha parte dos gastos que contam no orçamento geral do ciclo (BE-217), com ou sem limite definido. Sai do
 * total da lista de lançamentos, que não depende da página: por isso `limit: 1`.
 */
export function useGeneralSpending(cycleId: string, enabled: boolean) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.generalSpending(ws ?? '', cycleId),
    queryFn: ({ signal }) =>
      api.get<TransactionList>(`${wsPath(ws!)}/transactions`, {
        query: { cycle_id: cycleId, budget: GENERAL_BUDGET, limit: 1 },
        signal,
      }),
    enabled: ws !== null && enabled,
    select: (data) => data.totals.my_expense_cents,
  });
}
