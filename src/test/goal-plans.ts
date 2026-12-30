import type { ChecklistItem } from '@/features/cycles/types';
import { db, type DbGoal } from './db';

/** O planejado das reservas por ciclo (BE-123, BE-126), sobre o banco dos mocks. */

/** Saldo inicial + aportes − retiradas ± ajustes. */
export const goalBalance = (goal: DbGoal) =>
  db.goalMovements
    .filter((m) => m.goal_id === goal.id)
    .reduce((sum, m) => sum + m.amount_cents, goal.initial_balance_cents);

/** Sem alvo, nada limita o aporte. */
const remainingOf = (goal: DbGoal) =>
  goal.target_cents === null ? Infinity : Math.max(goal.target_cents - goalBalance(goal), 0);

const openCycles = (ws: string) =>
  db.cycles
    .filter((c) => c.workspace_id === ws && c.status !== 'closed')
    .sort((a, b) => a.reference_month.localeCompare(b.reference_month));

/** Planejado, aportado e retirado da reserva no ciclo (a view `goal_cycle_totals`). */
export function goalCycleTotals(goalId: string, cycleId: string) {
  const moved = db.goalMovements
    .filter((m) => m.goal_id === goalId && m.cycle_id === cycleId)
    .map((m) => m.amount_cents);
  const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
  const plan = db.goalPlans.find((p) => p.goal_id === goalId && p.cycle_id === cycleId);
  return {
    planned_cents: plan?.planned_cents ?? 0,
    deposited_cents: sum(moved.filter((v) => v > 0)),
    withdrawn_cents: -sum(moved.filter((v) => v < 0)),
  };
}

export function putPlan(ws: string, goalId: string, cycleId: string, planned_cents: number): void {
  db.goalPlans = db.goalPlans.filter((p) => p.goal_id !== goalId || p.cycle_id !== cycleId);
  db.goalPlans.push({ workspace_id: ws, goal_id: goalId, cycle_id: cycleId, planned_cents });
}

/** Tira o planejado dos ciclos não fechados. Os aportes feitos ficam. */
export function dropOpenPlans(goal: DbGoal): void {
  const open = new Set(openCycles(goal.workspace_id).map((c) => c.id));
  db.goalPlans = db.goalPlans.filter((p) => p.goal_id !== goal.id || !open.has(p.cycle_id));
}

/**
 * Refaz o planejado nos ciclos não fechados: o aporte mensal sem passar do que falta, descontado o
 * que os ciclos anteriores ainda vão aportar, e nunca menor que o já aportado.
 */
export function applyGoalToOpenCycles(goal: DbGoal): void {
  dropOpenPlans(goal);
  let left = remainingOf(goal);
  for (const cycle of openCycles(goal.workspace_id)) {
    const { deposited_cents: deposited } = goalCycleTotals(goal.id, cycle.id);
    const planned = Math.max(
      deposited,
      Math.min(goal.monthly_contribution_cents, deposited + left),
    );
    left -= planned - deposited;
    if (planned > 0) putPlan(goal.workspace_id, goal.id, cycle.id, planned);
  }
}

/** Aporte de cada reserva ativa no ciclo recém-criado; devolve quantas entraram. */
export function planNewCycle(ws: string, cycleId: string): number {
  let count = 0;
  for (const goal of db.goals.filter((g) => g.workspace_id === ws && !g.archived_at)) {
    const expected = openCycles(ws)
      .filter((c) => c.id !== cycleId)
      .map((c) => goalCycleTotals(goal.id, c.id))
      .reduce((sum, x) => sum + Math.max(x.planned_cents - x.deposited_cents, 0), 0);
    const planned = Math.min(goal.monthly_contribution_cents, remainingOf(goal) - expected);
    if (planned <= 0) continue;
    putPlan(ws, goal.id, cycleId, planned);
    count += 1;
  }
  return count;
}

/** Aportes (despesa) e retiradas (receita já recebida) do ciclo no checklist. */
export function goalChecklistItems(ws: string, cycleId: string): ChecklistItem[] {
  return db.goals
    .filter((g) => g.workspace_id === ws)
    .flatMap((goal) => {
      const {
        planned_cents: planned,
        deposited_cents: deposited,
        withdrawn_cents: withdrawn,
      } = goalCycleTotals(goal.id, cycleId);
      const items: ChecklistItem[] = [];
      if (planned > 0 || deposited > 0) {
        items.push({
          item_kind: 'goal_contribution',
          item_id: goal.id,
          label: goal.name,
          type: 'expense',
          due_date: null,
          amount_cents: Math.max(planned, deposited),
          pending_cents: Math.max(planned - deposited, 0),
          is_settled: deposited >= planned,
          planned_cents: planned,
          deposited_cents: deposited,
        });
      }
      if (withdrawn > 0) {
        items.push({
          item_kind: 'goal_withdrawal',
          item_id: goal.id,
          label: goal.name,
          type: 'income',
          due_date: null,
          amount_cents: withdrawn,
          pending_cents: 0,
          is_settled: true,
        });
      }
      return items;
    });
}
