import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { PutBudgetBody } from './schemas';
import type { Budget, BudgetList } from './types';

/**
 * Limites padrão (`cycleId` nulo) ou os próprios de um ciclo (BE-121). `undefined` não consulta: o
 * ciclo ainda não carregou.
 */
export function useBudgets(cycleId: string | null | undefined) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.budgets(ws ?? '', cycleId ?? null),
    queryFn: ({ signal }) =>
      api.get<BudgetList>(`${wsPath(ws!)}/budgets`, {
        query: cycleId ? { cycle_id: cycleId } : undefined,
        signal,
      }),
    enabled: ws !== null && cycleId !== undefined,
    select: (data) => data.items,
  });
}

/** O que mostra a reserva dos orçamentos num ciclo (BE-167). */
const RESERVED_VIEWS: unknown[] = ['budgets', 'summary', 'checklist', 'category-totals'];

const isBudgetList = ({ queryKey }: { queryKey: readonly unknown[] }) => {
  const filters = queryKey[3];
  return (
    typeof filters === 'object' &&
    filters !== null &&
    'budget' in filters &&
    filters.budget !== null
  );
};

/**
 * Os limites cadastrados e, em todos os ciclos, o que depende deles: o padrão vale em todos, e o que
 * falta gastar entra nas despesas.
 */
export const invalidateBudgets = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.budgetsAll(ws) }),
    qc.invalidateQueries({
      queryKey: keys.cycles(ws),
      predicate: ({ queryKey }) => RESERVED_VIEWS.includes(queryKey[4]),
    }),
    // Dar limite a uma categoria tira os gastos dela da lista do orçamento geral, e tirar devolve.
    qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'], predicate: isBudgetList }),
  ]);

/**
 * Grava o limite de uma categoria, ou o geral (`GENERAL_BUDGET`): `PUT` cria ou troca, `null` apaga (`DELETE`). As gravações da
 * mesma categoria vão uma de cada vez, na ordem em que foram feitas, e só a última refaz as listas:
 * assim a resposta de um valor antigo não aparece por cima do novo.
 */
export function useSaveBudget(categoryId: string, cycleId: string | null) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const mutationKey = ['ws', ws, 'budgets', categoryId, cycleId];
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join('/') },
    mutationFn: async (amountCents: number | null) => {
      const path = `${wsPath(ws!)}/budgets/${encodeURIComponent(categoryId)}`;
      if (amountCents === null) {
        await api.delete(path, { query: cycleId ? { cycle_id: cycleId } : undefined });
      } else {
        await api.put<Budget>(path, {
          amount_cents: amountCents,
          cycle_id: cycleId,
        } satisfies PutBudgetBody);
      }
    },
    onSettled: () => (qc.isMutating({ mutationKey }) > 1 ? undefined : invalidateBudgets(qc, ws!)),
  });
}
