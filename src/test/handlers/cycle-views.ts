import type {
  CategoryTotal,
  CategoryTotals,
  ChecklistItem,
  CycleSummary,
  Statement,
} from '@/features/cycles/types';
import type { CyclePeopleBalances } from '@/features/settlements/types';
import type { Transaction } from '@/features/transactions/types';
import { db, inWorkspace } from '../db';
import { goalChecklistItems } from '../goal-plans';
import {
  isPersonEntry,
  personCycleAmounts,
  personCycleBalances,
  personName,
  settledByPerson,
} from '../person-balances';
import { cycleBudgets } from './budgets';

/**
 * As views do backend (`cycle_checklist`, `cycle_summary` e `cycle_category_totals`, BE-058 a
 * BE-060) refeitas sobre o
 * banco dos mocks, para resumo, checklist e lista de ciclos baterem entre si.
 */

const isCard = (ws: string, accountId: string | null) =>
  accountId !== null &&
  inWorkspace(db.accounts, ws).some((a) => a.id === accountId && a.kind === 'credit_card');

/** O resto que veio da fatura anterior e o que passou para a seguinte (BE-117). */
function statementCarried(accountId: string, cycleId: string) {
  const sum = (field: 'to_cycle_id' | 'from_cycle_id') =>
    db.carryovers
      .filter((k) => k.account_id === accountId && k[field] === cycleId)
      .reduce((total, k) => total + k.amount_cents, 0);
  return { carried_in_cents: sum('to_cycle_id'), carried_out_cents: sum('from_cycle_id') };
}

/** Situação da fatura (BE-116): o que falta é valor − pago − o que passou, nunca menor que 0. */
export function statementPayment(
  s: Pick<Statement, 'settled_at' | 'settled_amount_cents'>,
  amount: number,
  carriedOut = 0,
): Pick<Statement, 'settled_amount_cents' | 'pending_cents' | 'status'> {
  if (s.settled_at === null) {
    return { settled_amount_cents: null, pending_cents: amount, status: 'open' };
  }
  // Sem valor registrado (cenários antigos), paga por inteiro.
  const paid = s.settled_amount_cents ?? amount;
  const pending = Math.max(amount - carriedOut - paid, 0);
  return {
    settled_amount_cents: s.settled_amount_cents,
    pending_cents: pending,
    status: pending > 0 ? 'partial' : 'paid',
  };
}

/** Itens do checklist: faturas, lançamentos fora do cartão o saldo de cada pessoa e as reservas. */
export function checklistItems(ws: string, cycleId: string): ChecklistItem[] {
  const transactions = inWorkspace(db.transactions, ws).filter((t) => t.cycle_id === cycleId);

  const statements: ChecklistItem[] = inWorkspace(db.statements, ws)
    .filter((s) => s.cycle_id === cycleId)
    .map((s) => {
      const carried = statementCarried(s.account_id, cycleId);
      const projected = transactions
        .filter((t) => t.type === 'expense' && t.account_id === s.account_id)
        .reduce((sum, t) => sum + t.amount_cents, carried.carried_in_cents);
      const amount = s.closed_amount_cents ?? projected;
      const payment = statementPayment(s, amount, carried.carried_out_cents);
      return {
        item_kind: 'statement',
        item_id: s.id,
        label: s.account_name,
        type: 'expense',
        due_date: s.due_date,
        amount_cents: amount,
        ...payment,
        is_settled: payment.status === 'paid',
        account_id: s.account_id,
        custom_dates: s.custom_dates,
        ...carried,
        closed_on: s.closed_on,
        projected_cents: projected,
      };
    });

  const loose: ChecklistItem[] = transactions
    .filter((t) => !isCard(ws, t.account_id) && !t.paid_by_person_id && !isPersonEntry(ws, t))
    .map((t) => ({
      item_kind: 'transaction',
      item_id: t.id,
      label: t.description,
      type: t.type,
      due_date: t.due_date,
      amount_cents: t.amount_cents,
      pending_cents: t.settled_at !== null ? 0 : t.amount_cents,
      is_settled: t.settled_at !== null,
      account_id: t.account_id,
      category_id: t.category_id,
      custom_dates: t.custom_dates,
      recurring_template_id: t.recurring_template_id,
      custom_amount: t.custom_amount,
      installment_plan_id: t.installment_plan_id,
    }));

  // O saldo com cada pessoa mais o que já foi acertado no mesmo sentido (BE-168): dinheiro nos dois
  // sentidos dá um item em cada lista. O previsto do ciclo anterior entra no valor, e o combinado
  // limita o que falta (BE-114).
  const people: ChecklistItem[] = personCycleBalances(ws, { cycleId }).flatMap((b) => {
    const expected = b.balance_cents + b.forecast_in_cents;
    const firstDue = (type: 'income' | 'expense') =>
      transactions
        .filter(
          (t) =>
            t.type === type &&
            t.counterparty_person_id === b.person_id &&
            t.settled_at === null &&
            t.due_date !== null &&
            isPersonEntry(ws, t),
        )
        .map((t) => t.due_date!)
        .sort()[0] ?? null;
    const common = {
      item_id: b.person_id,
      label: personName(ws, b.person_id),
      owed_cents: b.owed_cents,
      settled_cents: b.settled_cents,
      received_cents: b.received_cents,
      agreed_cents: b.agreed_cents,
      deferred_cents: b.deferred_cents,
      carried_in_cents: b.carried_in_cents,
      forecast_in_cents: b.forecast_in_cents,
    };
    const items: ChecklistItem[] = [];
    if (expected > 0 || b.received_cents > 0 || (expected === 0 && b.paid_cents === 0)) {
      const pending = expected > 0 ? b.pending_cents : 0;
      items.push({
        ...common,
        item_kind: 'receivable',
        type: 'income',
        due_date: pending ? firstDue('income') : null,
        amount_cents: Math.max(expected, 0) + b.received_cents,
        pending_cents: pending,
        is_settled: pending === 0,
      });
    }
    if (expected < 0 || b.paid_cents > 0) {
      items.push({
        ...common,
        item_kind: 'payable',
        type: 'expense',
        due_date: expected < 0 ? firstDue('expense') : null,
        amount_cents: Math.max(-expected, 0) + b.paid_cents,
        pending_cents: Math.max(-expected, 0),
        is_settled: expected >= 0,
      });
    }
    return items;
  });

  // O que falta gastar de cada orçamento aberto (BE-167).
  const budgets: ChecklistItem[] = cycleBudgets(ws, cycleId)
    .items.filter((b) => b.reserved_cents > 0)
    .map((b) => ({
      item_kind: 'budget',
      item_id: b.category_id ?? cycleId,
      category_id: b.category_id,
      label: b.name,
      type: 'expense',
      due_date: null,
      amount_cents: b.reserved_cents,
      pending_cents: b.reserved_cents,
      is_settled: false,
      limit_cents: b.limit_cents,
      spent_cents: b.spent_cents,
    }));

  return [...statements, ...loose, ...people, ...goalChecklistItems(ws, cycleId), ...budgets];
}

/**
 * `GET {ws}/cycles/{id}/people-balances` (BE-104): quem tem movimento no ciclo ou saldo de ciclos
 * mais antigos (de qualquer status), arquivadas inclusive e "eu" nunca. Quem deve mais primeiro.
 */
export function cyclePeopleBalances(ws: string, cycleId: string): CyclePeopleBalances {
  const cycles = inWorkspace(db.cycles, ws);
  const month = cycles.find((c) => c.id === cycleId)!.reference_month;
  const older = new Set(cycles.filter((c) => c.reference_month < month).map((c) => c.id));
  const items = inWorkspace(db.people, ws)
    .filter((p) => !p.is_self)
    .flatMap((p) => {
      const rows = personCycleBalances(ws, { personId: p.id });
      const current = rows.find((b) => b.cycle_id === cycleId);
      const previous = rows
        .filter((b) => older.has(b.cycle_id))
        .reduce((sum, b) => sum + b.balance_cents, 0);
      if (!current && previous === 0) return [];
      return {
        person_id: p.id,
        name: p.name,
        ...personCycleAmounts(current),
        previous_balance_cents: previous,
      };
    });
  const total = (i: (typeof items)[number]) => i.balance_cents + i.previous_balance_cents;
  items.sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name, 'pt-BR'));
  return { items };
}

/** O que já entrou menos o que já saiu no ciclo, como a view `cycle_settled` (BE-194). */
function settledNet(ws: string, cycleId: string): number {
  return checklistItems(ws, cycleId).reduce((net, i) => {
    switch (i.item_kind) {
      case 'statement':
        return i.status === 'open' ? net : net - (i.settled_amount_cents ?? i.amount_cents);
      case 'receivable':
        return net + i.received_cents;
      case 'goal_contribution':
        return net - i.deposited_cents;
      default: {
        const settled = i.amount_cents - i.pending_cents;
        return i.type === 'income' ? net + settled : net - settled;
      }
    }
  }, 0);
}

/** Saldo no banco de agora (BE-194); `null` se não foi informado. */
export function bankBalance(ws: string, cycleId: string): number | null {
  const saved = db.bankBalances.find((b) => b.cycle_id === cycleId);
  return saved ? saved.balance_cents + settledNet(ws, cycleId) - saved.settled_cents : null;
}

/** Grava o saldo de agora (`null` apaga), com o que já foi pago até aqui. */
export function saveBankBalance(ws: string, cycleId: string, cents: number | null): void {
  db.bankBalances = db.bankBalances.filter((b) => b.cycle_id !== cycleId);
  if (cents === null) return;
  db.bankBalances.push({
    cycle_id: cycleId,
    balance_cents: cents,
    settled_cents: settledNet(ws, cycleId),
  });
}

/** `GET {ws}/cycles/{id}/summary` (BE-058) sobre os itens do checklist. */
export function cycleSummary(ws: string, cycleId: string): CycleSummary {
  const items = checklistItems(ws, cycleId);
  const sum = (type: ChecklistItem['type'], field: 'amount_cents' | 'pending_cents') =>
    items.filter((i) => i.type === type).reduce((total, i) => total + i[field], 0);
  const pendingIncome = sum('income', 'pending_cents');
  const pendingExpense = sum('expense', 'pending_cents');
  // O que passa do combinado é receita do próximo ciclo (BE-186).
  const deferred = personCycleBalances(ws, { cycleId }).reduce((n, b) => n + b.deferred_cents, 0);
  const bank = bankBalance(ws, cycleId);
  return {
    cycle_id: cycleId,
    bank_balance_cents: bank,
    pending_income_cents: pendingIncome,
    pending_expense_cents: pendingExpense,
    projected_balance_cents: (bank ?? 0) + pendingIncome - pendingExpense,
    total_income_cents: sum('income', 'amount_cents') - deferred,
    total_expense_cents: sum('expense', 'amount_cents'),
    deferred_income_cents: deferred,
    budget_reserved_cents: cycleBudgets(ws, cycleId).totals.reserved_cents,
    pending_count: items.filter((i) => !i.is_settled).length,
    items_count: items.length,
  };
}

/** Pendentes primeiro, depois por vencimento (sem vencimento no fim) e nome, como o BE-059. */
export function checklistOrder(a: ChecklistItem, b: ChecklistItem): number {
  return (
    Number(a.is_settled) - Number(b.is_settled) ||
    (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') ||
    a.label.localeCompare(b.label, 'pt-BR')
  );
}

/**
 * `GET {ws}/cycles/{id}/category-totals` (BE-060): despesas de todas as contas por categoria.
 * `group_by=parent` soma as filhas na mãe; `share` escolhe o valor de `total_cents`, `percent` e
 * da ordenação, sem trocar `amount_cents` e `my_amount_cents`.
 */
export function categoryTotals(
  ws: string,
  cycleId: string,
  { share, groupBy }: { share: 'total' | 'mine'; groupBy: 'category' | 'parent' },
): CategoryTotals {
  const categories = inWorkspace(db.categories, ws);
  const groups = new Map<string | null, { amount: number; mine: number }>();
  for (const t of inWorkspace(db.transactions, ws)) {
    if (t.cycle_id !== cycleId || t.type !== 'expense') continue;
    const category = categories.find((c) => c.id === t.category_id);
    const key = category ? (groupBy === 'parent' && category.parent_id) || category.id : null;
    const entry = groups.get(key) ?? { amount: 0, mine: 0 };
    entry.amount += t.amount_cents;
    entry.mine += t.my_amount_cents;
    groups.set(key, entry);
  }
  const value = (e: { amount: number; mine: number }) => (share === 'mine' ? e.mine : e.amount);
  const total = [...groups.values()].reduce((sum, e) => sum + value(e), 0);
  const items: CategoryTotal[] = [...groups]
    .map(([id, e]) => {
      const category = categories.find((c) => c.id === id);
      return {
        category_id: id,
        code: category?.code ?? null,
        name: category?.name ?? 'Sem categoria',
        color: category?.color ?? null,
        amount_cents: e.amount,
        my_amount_cents: e.mine,
        percent: total === 0 ? 0 : Math.round((value(e) / total) * 1000) / 1000,
      };
    })
    .sort((a, b) =>
      share === 'mine' ? b.my_amount_cents - a.my_amount_cents : b.amount_cents - a.amount_cents,
    );
  const summary = cycleSummary(ws, cycleId);
  const checklist = checklistItems(ws, cycleId);
  const reconciliation = {
    expenses_cents: [...groups.values()].reduce((sum, e) => sum + e.amount, 0),
    people_cents: 0,
    statement_carried_in_cents: checklist.reduce(
      (sum, i) => sum + (i.item_kind === 'statement' ? i.carried_in_cents : 0),
      0,
    ),
    statement_adjustments_cents: checklist.reduce(
      (sum, i) => sum + (i.item_kind === 'statement' ? i.amount_cents - i.projected_cents : 0),
      0,
    ),
    goal_contributions_cents: goalChecklistItems(ws, cycleId).reduce(
      (sum, i) => sum + i.amount_cents,
      0,
    ),
    budget_reserved_cents: summary.budget_reserved_cents,
    total_expense_cents: summary.total_expense_cents,
  };
  // O resto da diferença é o que as contas com pessoas abatem ou somam (BE-191).
  reconciliation.people_cents =
    reconciliation.total_expense_cents -
    reconciliation.expenses_cents -
    reconciliation.statement_carried_in_cents -
    reconciliation.statement_adjustments_cents -
    reconciliation.goal_contributions_cents -
    reconciliation.budget_reserved_cents;
  return {
    share,
    items,
    total_cents: total,
    positive_balance_cents: Math.max(summary.projected_balance_cents, 0),
    budget_reserved_cents: summary.budget_reserved_cents,
    reconciliation,
  };
}

/**
 * `GET {ws}/cycles/{id}/statements` (BE-061): as faturas na ordem das contas, com o valor somado
 * dos lançamentos `expense` do cartão no ciclo (fatura sem lançamentos vale 0).
 */
export function cycleStatements(ws: string, cycleId: string): Statement[] {
  const accounts = inWorkspace(db.accounts, ws);
  const order = (accountId: string) => accounts.find((a) => a.id === accountId)?.sort_order ?? 0;
  const expenses = inWorkspace(db.transactions, ws).filter(
    (t) => t.cycle_id === cycleId && t.type === 'expense',
  );
  return inWorkspace(db.statements, ws)
    .filter((s) => s.cycle_id === cycleId)
    .sort(
      (a, b) =>
        order(a.account_id) - order(b.account_id) ||
        a.account_name.localeCompare(b.account_name, 'pt-BR'),
    )
    .map((s) => {
      const own = expenses.filter((t) => t.account_id === s.account_id);
      const carried = statementCarried(s.account_id, cycleId);
      const projected = own.reduce((sum, t) => sum + t.amount_cents, carried.carried_in_cents);
      const amount = s.closed_amount_cents ?? projected;
      return {
        id: s.id,
        account_id: s.account_id,
        account_name: s.account_name,
        closing_date: s.closing_date,
        due_date: s.due_date,
        custom_dates: s.custom_dates,
        settled_at: s.settled_at,
        amount_cents: amount,
        ...statementPayment(s, amount, carried.carried_out_cents),
        transactions_count: own.length,
        ...carried,
        closed_on: s.closed_on,
        projected_cents: projected,
      };
    });
}

/**
 * `is_settled` como o BE-070 calcula: num cartão, a fatura do ciclo está paga por inteiro (BE-116); nas outras contas,
 * `settled_at` preenchido, ou a conta da pessoa zerada quando o lançamento é com ela (BE-168).
 */
export function effectiveSettled(ws: string, t: Transaction): boolean {
  const isCard = inWorkspace(db.accounts, ws).some(
    (a) => a.id === t.account_id && a.kind === 'credit_card',
  );
  if (!isCard) return t.settled_at !== null || t.is_settled || settledByPerson(ws, t);
  const statement = cycleStatements(ws, t.cycle_id).find((s) => s.account_id === t.account_id);
  return statement ? statement.status === 'paid' : t.is_settled;
}
