import { api } from '@/api/client';
import type { components } from '@/api/types';
import type { Account } from '@/features/accounts/types';
import type { CycleBudgets } from '@/features/budgets/types';
import type { Category } from '@/features/categories/types';
import type { InstallmentPlanList } from '@/features/installments/types';
import type { Person } from '@/features/people/types';
import type { CyclePeopleBalances, PersonBalances } from '@/features/settlements/types';
import { mergePages } from '@/features/transactions/hooks/useTransactions';
import type {
  Transaction,
  TransactionList,
  TransactionTotals,
} from '@/features/transactions/types';
import { wsPath, type WorkspaceDetail } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import type {
  CategoryTotals,
  CycleChecklist,
  CycleDetail,
  CycleSummary,
  Statement,
  StatementList,
} from '../types';

/** `GET {ws}/cycles/{id}/goals` (BE-216). */
export type CycleGoals = components['schemas']['CycleGoals'];

/** Tudo de um ciclo, como a API manda. */
export interface CycleData {
  workspace: WorkspaceDetail;
  cycle: CycleDetail;
  /** O ciclo atual do espaço, para saber se este é planejado ou reaberto. */
  openCycle: Pick<CycleDetail, 'reference_month'> | null;
  summary: CycleSummary;
  checklist: CycleChecklist;
  statements: Statement[];
  transactions: Transaction[];
  totals: TransactionTotals & Pick<TransactionList['totals'], 'by_account'>;
  plans: { expense: InstallmentPlanList; income: InstallmentPlanList };
  people: CyclePeopleBalances['items'];
  /** O extrato de cada um de `people`, por pessoa, com os itens deste ciclo. */
  balances: Map<string, PersonBalances>;
  budgets: CycleBudgets;
  goals: CycleGoals['items'];
  categoryTotals: CategoryTotals;
  accounts: Account[];
  categories: Category[];
  /** Arquivadas inclusive, para dar nome a quem pagou ou recebeu. */
  persons: Person[];
}

/** Alguém mudou o ciclo durante a busca, duas vezes seguidas. */
export class CycleChangedError extends Error {
  override name = 'CycleChangedError';
  constructor() {
    super(t('cycles.pdf.changed'));
  }
}

/** O máximo por página da API (BE-070). */
const PAGE = 500;

type Query = Record<string, string | number | boolean>;

/**
 * Busca tudo direto na API, sem o cache da tela: cache velho na tela se corrige, no papel não. Uma
 * busca que falha derruba todas, porque um papel incompleto pareceria completo.
 */
async function load(ws: string, cycleId: string, signal?: AbortSignal): Promise<CycleData> {
  const get = <T>(path: string, query?: Query) =>
    api.get<T>(`${wsPath(ws)}${path}`, { query, signal });
  const cyclePath = (id: string) => `/cycles/${encodeURIComponent(id)}`;
  const inCycle = <T>(path: string, query?: Query) => get<T>(`${cyclePath(cycleId)}${path}`, query);
  const items = async <T>(path: string) =>
    (await get<{ items: T[] }>(path, { include_archived: true })).items;

  const allTransactions = async () => {
    const pages: TransactionList[] = [];
    let cursor: string | null = null;
    do {
      const page: TransactionList = await get<TransactionList>('/transactions', {
        cycle_id: cycleId,
        limit: PAGE,
        ...(cursor ? { cursor } : {}),
      });
      pages.push(page);
      cursor = page.next_cursor;
    } while (cursor !== null);
    return { transactions: mergePages(pages), totals: pages.at(-1)!.totals };
  };

  const cycleAndPlans = async () => {
    const cycle = await inCycle<CycleDetail>('');
    const plans = (type: 'expense' | 'income') =>
      get<InstallmentPlanList>('/installment-plans', {
        month: cycle.reference_month,
        state: 'active',
        type,
      });
    const [expense, income] = await Promise.all([plans('expense'), plans('income')]);
    return { cycle, plans: { expense, income } };
  };

  const workspaceAndOpen = async () => {
    const workspace = await get<WorkspaceDetail>('');
    const openCycle = workspace.open_cycle_id
      ? await get<CycleDetail>(cyclePath(workspace.open_cycle_id))
      : null;
    return { workspace, openCycle };
  };

  const peopleAndBalances = async () => {
    const people = (await inCycle<CyclePeopleBalances>('/people-balances')).items;
    const balances = await Promise.all(
      people.map(({ person_id }) =>
        // Com os zerados, para dar nome ao ciclo de onde veio cada saldo.
        get<PersonBalances>(`/people/${encodeURIComponent(person_id)}/balances`, {
          cycle_id: cycleId,
          include_zero: true,
        }),
      ),
    );
    return { people, balances: new Map(people.map((p, i) => [p.person_id, balances[i]!])) };
  };

  const [
    space,
    cycle,
    transactions,
    people,
    summary,
    checklist,
    statements,
    budgets,
    goals,
    categoryTotals,
    accounts,
    categories,
    persons,
  ] = await Promise.all([
    workspaceAndOpen(),
    cycleAndPlans(),
    allTransactions(),
    peopleAndBalances(),
    inCycle<CycleSummary>('/summary'),
    inCycle<CycleChecklist>('/checklist'),
    inCycle<StatementList>('/statements'),
    inCycle<CycleBudgets>('/budgets'),
    inCycle<CycleGoals>('/goals'),
    inCycle<CategoryTotals>('/category-totals', { share: 'total', group_by: 'category' }),
    items<Account>('/accounts'),
    items<Category>('/categories'),
    items<Person>('/people'),
  ]);

  return {
    ...space,
    ...cycle,
    ...transactions,
    ...people,
    summary,
    checklist,
    statements: statements.items,
    budgets,
    goals: goals.items,
    categoryTotals,
    accounts,
    categories,
    persons,
  };
}

const sum = <T>(items: T[], value: (item: T) => number) =>
  items.reduce((total, item) => total + value(item), 0);

/** As partes do ciclo vieram de buscas separadas: contam a mesma história? */
export function addsUp(data: CycleData): boolean {
  const { summary, checklist, transactions, totals, categoryTotals } = data;
  const ofType = (type: Transaction['type']) =>
    sum(
      transactions.filter((tx) => tx.type === type),
      (tx) => tx.amount_cents,
    );
  return (
    sum(checklist.expenses, (i) => i.amount_cents) === summary.total_expense_cents &&
    sum(checklist.expenses, (i) => i.pending_cents) === summary.pending_expense_cents &&
    sum(checklist.incomes, (i) => i.amount_cents) - summary.deferred_income_cents ===
      summary.total_income_cents &&
    sum(checklist.incomes, (i) => i.pending_cents) === summary.pending_income_cents &&
    transactions.length === totals.count &&
    ofType('expense') === totals.expense_cents &&
    ofType('income') === totals.income_cents &&
    categoryTotals.reconciliation.total_expense_cents === summary.total_expense_cents
  );
}

/** Os dados do ciclo, conferidos. Se as somas não batem, alguém mexeu nele: busca mais uma vez. */
export async function fetchCycle(
  ws: string,
  cycleId: string,
  signal?: AbortSignal,
): Promise<CycleData> {
  const first = await load(ws, cycleId, signal);
  if (addsUp(first)) return first;
  const second = await load(ws, cycleId, signal);
  if (addsUp(second)) return second;
  throw new CycleChangedError();
}
