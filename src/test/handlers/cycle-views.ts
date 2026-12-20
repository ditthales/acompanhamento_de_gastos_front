import type { ChecklistItem, CycleSummary } from '@/features/cycles/types';
import { db, inWorkspace } from '../db';

/**
 * As views do backend (`cycle_checklist` e `cycle_summary`, BE-058 e BE-059) refeitas sobre o
 * banco dos mocks, para resumo, checklist e lista de ciclos baterem entre si.
 */

const isCard = (ws: string, accountId: string | null) =>
  accountId !== null &&
  inWorkspace(db.accounts, ws).some((a) => a.id === accountId && a.kind === 'credit_card');

/** Itens do checklist do ciclo: faturas, lançamentos fora do cartão e valores a receber. */
export function checklistItems(ws: string, cycleId: string): ChecklistItem[] {
  const transactions = inWorkspace(db.transactions, ws).filter((t) => t.cycle_id === cycleId);

  const statements: ChecklistItem[] = inWorkspace(db.statements, ws)
    .filter((s) => s.cycle_id === cycleId)
    .map((s) => ({
      item_kind: 'statement',
      item_id: s.id,
      label: s.account_name,
      type: 'expense',
      due_date: s.due_date,
      amount_cents: transactions
        .filter((t) => t.type === 'expense' && t.account_id === s.account_id)
        .reduce((sum, t) => sum + t.amount_cents, 0),
      is_settled: s.settled_at !== null,
      account_id: s.account_id,
      settled_amount_cents: s.settled_amount_cents,
    }));

  const loose: ChecklistItem[] = transactions
    .filter((t) => !isCard(ws, t.account_id))
    .map((t) => ({
      item_kind: 'transaction',
      item_id: t.id,
      label: t.description,
      type: t.type,
      due_date: t.due_date,
      amount_cents: t.amount_cents,
      is_settled: t.settled_at !== null,
      account_id: t.account_id,
      category_id: t.category_id,
    }));

  const owed = new Map<string, { name: string; owed: number; settled: number }>();
  for (const t of transactions) {
    for (const share of t.shares) {
      const entry = owed.get(share.person_id) ?? { name: share.person_name, owed: 0, settled: 0 };
      entry.owed += share.amount_cents;
      owed.set(share.person_id, entry);
    }
  }
  for (const s of inWorkspace(db.settlements, ws).filter((s) => s.cycle_id === cycleId)) {
    const name = inWorkspace(db.people, ws).find((p) => p.id === s.person_id)?.name ?? '';
    const entry = owed.get(s.person_id) ?? { name, owed: 0, settled: 0 };
    entry.settled += s.amount_cents;
    owed.set(s.person_id, entry);
  }
  const receivables: ChecklistItem[] = [...owed].map(([personId, e]) => ({
    item_kind: 'receivable',
    item_id: personId,
    label: e.name,
    type: 'income',
    due_date: null,
    amount_cents: e.owed - e.settled,
    is_settled: e.owed - e.settled <= 0,
    owed_cents: e.owed,
    settled_cents: e.settled,
  }));

  return [...statements, ...loose, ...receivables];
}

/** `GET {ws}/cycles/{id}/summary` (BE-058) sobre os itens do checklist. */
export function cycleSummary(ws: string, cycleId: string): CycleSummary {
  const items = checklistItems(ws, cycleId);
  const sum = (filter: (i: ChecklistItem) => boolean) =>
    items.filter(filter).reduce((total, i) => total + i.amount_cents, 0);
  const pendingIncome = sum((i) => i.type === 'income' && !i.is_settled);
  const pendingExpense = sum((i) => i.type === 'expense' && !i.is_settled);
  return {
    cycle_id: cycleId,
    pending_income_cents: pendingIncome,
    pending_expense_cents: pendingExpense,
    projected_balance_cents: pendingIncome - pendingExpense,
    total_income_cents: sum((i) => i.type === 'income'),
    total_expense_cents: sum((i) => i.type === 'expense'),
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
