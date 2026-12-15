import type { Cycle } from '@/features/cycles/types';

/**
 * Selo do ciclo no seletor (FE-004):
 * - `current` (Atual): o ciclo `open`;
 * - `planned` (Planejado): `planned` posterior ao atual, ou qualquer `planned` sem ciclo atual;
 * - `reopened` (Reaberto): `planned` anterior ao atual (um ciclo fechado que foi reaberto);
 * - `closed` (Fechado).
 */
export type CycleBadgeKind = 'current' | 'planned' | 'reopened' | 'closed';

type CycleRef = Pick<Cycle, 'status' | 'reference_month'>;

export function cycleBadge(
  cycle: CycleRef,
  openCycle: Pick<Cycle, 'reference_month'> | null | undefined,
): CycleBadgeKind {
  if (cycle.status === 'open') return 'current';
  if (cycle.status === 'closed') return 'closed';
  if (!openCycle) return 'planned';
  // `reference_month` é ISO (`YYYY-MM-01`): a comparação de texto segue a ordem das datas.
  return cycle.reference_month < openCycle.reference_month ? 'reopened' : 'planned';
}
