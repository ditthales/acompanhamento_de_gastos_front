import { useRecurringList } from '@/features/recurring/hooks/useRecurring';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { useWorkspace } from '@/features/workspace/api';
import type { StepCounts } from '../lib/progress';

/**
 * Progresso do primeiro acesso (FE-014), tirado dos dados e não de um estado próprio: contas e
 * pessoas dos contadores do workspace (BE-021), regras e recorrentes das listas.
 */
export function useOnboardingProgress() {
  const workspace = useWorkspace();
  const rules = useSplitRuleList();
  const recurring = useRecurringList();
  const queries = [workspace, rules, recurring];

  let counts: StepCounts | null = null;
  if (workspace.data && rules.data && recurring.data) {
    counts = {
      accounts: workspace.data.accounts_count,
      people: workspace.data.people_count,
      split: rules.data.filter((r) => r.archived_at === null).length,
      recurring: recurring.data.items.filter((r) => r.archived_at === null).length,
    };
  }
  return {
    counts,
    cyclesCount: workspace.data?.cycles_count,
    error: queries.find((q) => q.isLoadingError)?.error ?? null,
    retry: () => queries.forEach((q) => q.isLoadingError && void q.refetch()),
  };
}
