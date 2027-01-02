import type { QueryClient } from '@tanstack/react-query';

/**
 * Chaves do TanStack Query. Tudo que é do workspace começa por `['ws', ws]`, para invalidar por
 * prefixo. Cada mutação documenta o que invalida.
 */
export const keys = {
  me: ['me'] as const,
  /** Se o servidor manda notificações (BE-200). */
  pushStatus: ['push', 'status'] as const,
  /** As notificações neste aparelho (FE-158): lido do navegador, não da API. */
  pushDevice: ['push', 'device'] as const,
  notificationPreferences: ['push', 'preferences'] as const,
  /** O que este aparelho faz com chaves de acesso (FE-160): lido do navegador, não da API. */
  passkeySupport: ['passkeys', 'support'] as const,
  /** O desafio para entrar com a chave, lido sem sessão. */
  passkeyOptions: ['passkeys', 'options'] as const,
  passkeys: ['passkeys', 'mine'] as const,
  /** O convite aberto em `/convite` (FE-142), que pode ser de quem nem tem conta. */
  invitation: (token: string) => ['invitation', token] as const,
  /** Modo do cadastro (BE-145), lido sem sessão. */
  registration: ['registration'] as const,
  /** As contas com sessão neste navegador (BE-212). */
  deviceAccounts: ['device-accounts'] as const,
  /** Pedido de autorização de um agente (BE-165). O espaço dele pode não ser o atual. */
  oauthRequest: (id: string) => ['oauth-request', id] as const,
  /** Os espaços da pessoa, arquivados inclusive (BE-180). */
  workspaces: ['workspaces'] as const,
  /** O que devo (BE-183): fora de `['ws', …]`, porque é da pessoa, e não de um espaço dela. */
  debts: ['debts'] as const,
  debt: (personId: string) => ['debts', personId] as const,
  /** Os pré-pagos que a dona da conta me mostra (BE-205). */
  debtPrepaid: (personId: string) => ['debts', personId, 'prepaid'] as const,
  debtPrepaidMovements: (personId: string, cardId: string) =>
    ['debts', personId, 'prepaid', cardId] as const,
  workspace: (ws: string) => ['ws', ws] as const,
  cycles: (ws: string) => ['ws', ws, 'cycles'] as const,
  cycle: (ws: string, id: string) => ['ws', ws, 'cycles', id] as const,
  summary: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'summary'] as const,
  deletionPreview: (ws: string, id: string) =>
    ['ws', ws, 'cycles', id, 'deletion-preview'] as const,
  checklist: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'checklist'] as const,
  categoryTotals: (ws: string, id: string, p: object) =>
    ['ws', ws, 'cycles', id, 'category-totals', p] as const,
  peopleBalances: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'people-balances'] as const,
  statements: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'statements'] as const,
  /** Prévia do fechamento de uma fatura numa data (BE-197). */
  closePreview: (ws: string, id: string, statementId: string, date: string) =>
    ['ws', ws, 'cycles', id, 'close-preview', statementId, date] as const,
  /** Gasto contra limite no ciclo (BE-122). Abaixo de `cycle`: o `invalidateCycle` já alcança. */
  cycleBudgets: (ws: string, id: string) => ['ws', ws, 'cycles', id, 'budgets'] as const,
  /** O gasto do orçamento geral (BE-217). Abaixo de `cycleBudgets`: muda junto com ele. */
  generalSpending: (ws: string, id: string) =>
    ['ws', ws, 'cycles', id, 'budgets', 'general-spending'] as const,
  /**
   * O que vence, de todos os ciclos não fechados (BE-202). O `invalidateCycle` alcança pela posição do nome,
   * porque pagar em um ciclo muda a conta inteira.
   */
  dueItems: (ws: string) => ['ws', ws, 'cycles', 'all', 'due-items'] as const,
  /**
   * Os recorrentes não mensais perto de renovar (BE-223). Fica entre os ciclos, como `dueItems`, porque pagar ou
   * apagar o lançamento também muda a lista.
   */
  renewals: (ws: string) => ['ws', ws, 'cycles', 'all', 'renewals'] as const,
  /** Vários ciclos lado a lado (BE-161). O `invalidateCycle` alcança pela posição do nome. */
  comparison: (ws: string, p: object) => ['ws', ws, 'cycles', 'reports', 'comparison', p] as const,
  budgetsAll: (ws: string) => ['ws', ws, 'budgets'] as const,
  /** Limites padrão (`cycleId` nulo) ou os próprios de um ciclo (BE-121). */
  budgets: (ws: string, cycleId: string | null) =>
    ['ws', ws, 'budgets', cycleId ?? 'default'] as const,
  /** Reservas, arquivadas inclusive (BE-124). O prefixo alcança cada reserva. */
  goals: (ws: string) => ['ws', ws, 'goals'] as const,
  goal: (ws: string, id: string) => ['ws', ws, 'goals', id] as const,
  goalMovements: (ws: string, id: string) => ['ws', ws, 'goals', id, 'movements'] as const,
  /** Cartões pré-pagos, arquivados inclusive (BE-204). O prefixo alcança cada cartão. */
  prepaidCards: (ws: string) => ['ws', ws, 'prepaid-cards'] as const,
  prepaidCard: (ws: string, id: string) => ['ws', ws, 'prepaid-cards', id] as const,
  prepaidMovements: (ws: string, id: string) =>
    ['ws', ws, 'prepaid-cards', id, 'movements'] as const,
  /** Quem vê o cartão (BE-205). Fora do prefixo dos cartões, para não ficar guardada no aparelho. */
  prepaidShares: (ws: string, id: string) => ['ws', ws, 'prepaid-shares', id] as const,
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
  /** Acessos de agentes de IA (BE-162). Nunca o token. */
  agentGrants: (ws: string) => ['ws', ws, 'agent-grants'] as const,
  /** Quem tem acesso ao espaço (BE-181) e os convites sem resposta (BE-182). */
  members: (ws: string) => ['ws', ws, 'members'] as const,
  invitations: (ws: string) => ['ws', ws, 'invitations'] as const,
  /** Histórico de alterações (BE-170). */
  auditLog: (ws: string, f: object) => ['ws', ws, 'audit-log', f] as const,
  settlements: (ws: string, f: object) => ['ws', ws, 'settlements', f] as const,
};

/** O que uma escrita num ciclo pode mudar nos outros, pelo que passa de um para o seguinte. */
const CARRIED_VIEWS: unknown[] = [
  'summary',
  'checklist',
  'statements',
  'people-balances',
  'comparison',
  'due-items',
  'renewals',
];

/**
 * Invalidação "do ciclo": quase toda escrita financeira muda resumo, checklist, gráficos e
 * saldos. Invalida tudo abaixo de `keys.cycle`, todas as listas de lançamentos e, nos **outros**
 * ciclos, resumo, checklist, faturas e saldos por pessoa: a dívida e o resto da fatura passam para
 * o ciclo seguinte (M7), então mudar um altera o outro. Só o que está na tela é buscado de novo; o
 * resto fica marcado como velho.
 */
export async function invalidateCycle(qc: QueryClient, ws: string, cycleId: string): Promise<void> {
  await Promise.all([
    qc.invalidateQueries({ queryKey: keys.cycle(ws, cycleId) }),
    qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
    qc.invalidateQueries({
      queryKey: keys.cycles(ws),
      predicate: ({ queryKey }) => CARRIED_VIEWS.includes(queryKey[4]),
    }),
  ]);
}
