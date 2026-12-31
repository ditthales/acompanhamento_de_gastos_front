import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { CategoryTotal, CategoryTotals } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';

export type Share = CategoryTotals['share'];
export type GroupBy = 'category' | 'parent';

/**
 * Totais de despesas por categoria do ciclo (BE-060). A chave entra abaixo de `keys.cycle`, então
 * toda escrita que invalida o ciclo (`invalidateCycle`) também refaz os gráficos.
 */
export function useCategoryTotals(
  cycleId: string,
  { share, groupBy, enabled = true }: { share: Share; groupBy: GroupBy; enabled?: boolean },
) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.categoryTotals(ws ?? '', cycleId, { share, group_by: groupBy }),
    queryFn: ({ signal }) =>
      api.get<CategoryTotals>(
        `${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/category-totals`,
        { query: { share, group_by: groupBy }, signal },
      ),
    enabled: ws !== null && enabled,
  });
}

/**
 * O valor que a tela mostra: o servidor manda os dois campos nos dois `share` (decidido em
 * 15/12/2026, BE-060), e "Só meu" exibe `my_amount_cents`.
 */
export const shownCents = (item: CategoryTotal, share: Share) =>
  share === 'mine' ? item.my_amount_cents : item.amount_cents;

/** Filtro da lista de lançamentos (BE-070): o id da categoria, ou `none` para "Sem categoria". */
export const transactionsHref = (cycleId: string, item: Pick<CategoryTotal, 'category_id'>) =>
  `/ciclos/${encodeURIComponent(cycleId)}/lancamentos?category_id=${encodeURIComponent(item.category_id ?? 'none')}`;

/** Os lançamentos de um orçamento. O geral abre em "Só meu", para o total da lista ser o gasto dele. */
export const budgetHref = (cycleId: string, categoryId: string | null) =>
  categoryId === null
    ? `/ciclos/${encodeURIComponent(cycleId)}/lancamentos?budget=general&share=mine`
    : transactionsHref(cycleId, { category_id: categoryId });
