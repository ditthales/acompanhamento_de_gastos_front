import { useCategoryTotals } from '@/features/dashboard/hooks/useCategoryTotals';

/**
 * A minha parte do gasto do ciclo por categoria, a mesma conta do orçamento (BE-122): a categoria
 * principal soma as subcategorias. Serve de referência também para quem ainda não tem limite, que o
 * `GET …/cycles/{id}/budgets` não lista.
 */
export function useCategorySpending(cycleId: string, enabled: boolean) {
  const own = useCategoryTotals(cycleId, { share: 'mine', groupBy: 'category', enabled });
  const grouped = useCategoryTotals(cycleId, { share: 'mine', groupBy: 'parent', enabled });
  const spentOf = (category: { id: string; parent_id: string | null }): number | null => {
    const totals = category.parent_id ? own.data : grouped.data;
    if (!totals) return null;
    return totals.items.find((i) => i.category_id === category.id)?.my_amount_cents ?? 0;
  };
  /** As categorias principais em que mais se gastou, para sugerir por onde começar. */
  const top = (count: number) =>
    (grouped.data?.items ?? [])
      .filter((i) => i.category_id !== null && i.my_amount_cents > 0)
      .slice(0, count)
      .map((i) => ({ id: i.category_id!, name: i.name, cents: i.my_amount_cents }));
  return { spentOf, top };
}
