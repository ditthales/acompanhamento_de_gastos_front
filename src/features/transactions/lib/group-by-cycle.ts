import type { Cycle } from '@/features/cycles/types';
import type { Transaction } from '../types';

export interface CycleGroup {
  cycleId: string;
  /** `null` enquanto os ciclos carregam, ou num ciclo além dos dez anos da lista. */
  cycle: Cycle | null;
  items: Transaction[];
}

/**
 * Os resultados por ciclo, do mais novo para o mais antigo. Uma compra do cartão pode cair no ciclo
 * seguinte ao da data dela, então a ordem dos grupos é a dos ciclos, e não a da primeira compra; os
 * ciclos sem nome vão para o fim. Dentro do grupo, a ordem do servidor.
 */
export function groupByCycle(
  items: readonly Transaction[],
  cycles: readonly Cycle[],
): CycleGroup[] {
  const groups = new Map<string, CycleGroup>();
  for (const item of items) {
    const group = groups.get(item.cycle_id) ?? {
      cycleId: item.cycle_id,
      cycle: cycles.find((c) => c.id === item.cycle_id) ?? null,
      items: [],
    };
    group.items.push(item);
    groups.set(item.cycle_id, group);
  }
  return [...groups.values()].sort((a, b) =>
    (b.cycle?.reference_month ?? '').localeCompare(a.cycle?.reference_month ?? ''),
  );
}
