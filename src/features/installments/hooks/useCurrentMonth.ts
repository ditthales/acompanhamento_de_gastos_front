import { useSession } from '@/features/auth/session';
import { useCycle } from '@/features/cycles/api';
import { useWorkspace } from '@/features/workspace/api';
import { todayIn } from '@/lib/dates';

/**
 * O mês em que uma parcela "deste ciclo" cai: o do ciclo atual ou, sem ele, o de hoje. `ready` só
 * depois de saber se há ciclo atual, para nada nascer com o mês errado.
 */
export function useCurrentMonth(enabled = true) {
  const { user } = useSession();
  const workspace = useWorkspace().data;
  const cycle = useCycle(enabled ? workspace?.open_cycle_id : null).data;
  return {
    currentMonth: cycle?.reference_month ?? `${todayIn(user?.timezone).slice(0, 7)}-01`,
    cycle,
    ready: workspace !== undefined && (!workspace.open_cycle_id || cycle !== undefined),
  };
}
