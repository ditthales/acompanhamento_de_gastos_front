import type { QueryClient } from '@tanstack/react-query';

/**
 * Chaves do TanStack Query. Tudo que é do workspace começa por `['ws', ws]`, para invalidar por
 * prefixo. Cada mutação documenta o que invalida.
 */
export const keys = {
  me: ['me'] as const,
  workspace: (ws: string) => ['ws', ws] as const,
  cycles: (ws: string) => ['ws', ws, 'cycles'] as const,
  cycle: (ws: string, id: string) => ['ws', ws, 'cycles', id] as const,
  summary: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'summary'] as const,
  checklist: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'checklist'] as const,
  categoryTotals: (ws: string, id: string, p: object) =>
    ['ws', ws, 'cycles', id, 'category-totals', p] as const,
  peopleBalances: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'people-balances'] as const,
  statements: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'statements'] as const,
  transactions: (ws: string, f: object) => ['ws', ws, 'transactions', f] as const,
  accounts: (ws: string) => ['ws', ws, 'accounts'] as const,
  /** Todas as contas, arquivadas inclusive (tela de cadastro, FE-020). */
  accountsAll: (ws: string) => ['ws', ws, 'accounts', 'all'] as const,
  categories: (ws: string) => ['ws', ws, 'categories'] as const,
  /** Todas as categorias, arquivadas inclusive (tela de cadastro, FE-021). */
  categoriesAll: (ws: string) => ['ws', ws, 'categories', 'all'] as const,
  people: (ws: string) => ['ws', ws, 'people'] as const,
  /** Todas as pessoas, arquivadas inclusive (tela de pessoas, FE-022). */
  peopleAll: (ws: string) => ['ws', ws, 'people', 'all'] as const,
  personBalances: (ws: string, id: string) => ['ws', ws, 'people', id, 'balances'] as const,
  splitRules: (ws: string) => ['ws', ws, 'split-rules'] as const,
  /** Todas as regras, arquivadas inclusive (tela de divisão, FE-023). */
  splitRulesAll: (ws: string) => ['ws', ws, 'split-rules', 'all'] as const,
  /** Uma regra com o `usage` (BE-042). */
  splitRule: (ws: string, id: string) => ['ws', ws, 'split-rules', id] as const,
  splitPreview: (ws: string, id: string, amountCents: number) =>
    ['ws', ws, 'split-rules', id, 'preview', amountCents] as const,
  plans: (ws: string, f: object) => ['ws', ws, 'installment-plans', f] as const,
  /** Um plano com as parcelas (BE-082). */
  plan: (ws: string, id: string) => ['ws', ws, 'installment-plans', 'detail', id] as const,
  projection: (ws: string, f: object) => ['ws', ws, 'installments', 'projection', f] as const,
  byAccount: (ws: string, f: object) => ['ws', ws, 'installments', 'by-account', f] as const,
  recurring: (ws: string) => ['ws', ws, 'recurring-templates'] as const,
  settlements: (ws: string, f: object) => ['ws', ws, 'settlements', f] as const,
};

/**
 * Invalidação "do ciclo": quase toda escrita financeira muda resumo, checklist, gráficos e
 * saldos. Invalida tudo abaixo de `keys.cycle`, todas as listas de lançamentos e os saldos por
 * pessoa dos outros ciclos, que trazem o que ficou dos ciclos anteriores (BE-104).
 */
export async function invalidateCycle(qc: QueryClient, ws: string, cycleId: string): Promise<void> {
  await Promise.all([
    qc.invalidateQueries({ queryKey: keys.cycle(ws, cycleId) }),
    qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
    qc.invalidateQueries({
      queryKey: keys.cycles(ws),
      predicate: ({ queryKey }) => queryKey[4] === 'people-balances',
    }),
  ]);
}
