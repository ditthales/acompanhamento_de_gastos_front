import { http, HttpResponse, type RequestHandler } from 'msw';
import type { CycleGoals } from '@/features/cycles/cycle-pdf/fetch';
import type { Cycle } from '@/features/cycles/types';
import {
  createGoalMovementSchema,
  createGoalSchema,
  putGoalBalanceSchema,
  putGoalPlanSchema,
  updateGoalSchema,
} from '@/features/goals/schemas';
import type {
  CreatedGoalMovement,
  Goal,
  GoalList,
  GoalMovementList,
  GoalPlan,
} from '@/features/goals/types';
import { addMonths, monthsBetween, todayIn } from '@/lib/dates';
import { db, unscoped, type DbGoal } from '../db';
import {
  applyGoalToOpenCycles,
  dropOpenPlans,
  goalBalance,
  goalCycleTotals,
  putPlan,
} from '../goal-plans';
import { currentReferenceMonth } from './installments';
import {
  access,
  businessRule,
  created,
  errorResponse,
  noContent,
  notFound,
  now,
  parseBody,
  wsUrl,
} from './shared';

/** Linha do banco → `Goal` da API, com saldo e previsão como o backend calcula (BE-124). */
export function goalView(goal: DbGoal): Goal {
  const { workspace_id, ...row } = goal;
  const balance_cents = goalBalance(goal);
  const remaining_cents =
    row.target_cents === null ? null : Math.max(row.target_cents - balance_cents, 0);
  const month = currentReferenceMonth(workspace_id);
  let months_left: number | null = remaining_cents === null ? null : 0;
  if (remaining_cents) {
    const monthly = row.monthly_contribution_cents;
    months_left = monthly > 0 ? Math.ceil(remaining_cents / monthly) : null;
  }
  let suggested: number | null = null;
  if (row.target_date && remaining_cents !== null) {
    const months = monthsBetween(month, row.target_date);
    if (remaining_cents === 0) suggested = 0;
    else if (months >= 0) suggested = Math.ceil(remaining_cents / Math.max(months, 1));
  }
  return {
    ...row,
    balance_cents,
    remaining_cents,
    months_left,
    expected_date: months_left ? addMonths(month, months_left) : null,
    suggested_contribution_cents: suggested,
  };
}

const goalsOf = (ws: string) => db.goals.filter((g) => g.workspace_id === ws);

const nameTaken = (ws: string, name: string, except?: string) =>
  goalsOf(ws).some(
    (g) => g.id !== except && !g.archived_at && g.name.toLowerCase() === name.toLowerCase(),
  );

const duplicateName = () =>
  errorResponse(409, 'DUPLICATE_NAME', [{ field: 'name', issue: 'duplicate' }]);

/** As reservas de um ciclo (BE-216), como o backend: com planejado ou movimento nele, ou ativas. */
function cycleGoals(ws: string, cycle: Cycle): CycleGoals {
  const sum = (items: { amount_cents: number }[]) =>
    items.reduce((total, m) => total + m.amount_cents, 0);
  const before = db.cycles.filter(
    (c) => c.workspace_id === ws && c.reference_month < cycle.reference_month,
  );
  const items = goalsOf(ws)
    .map((goal) => {
      const all = db.goalMovements.filter((m) => m.goal_id === goal.id);
      const movements = all
        .filter((m) =>
          m.cycle_id
            ? m.cycle_id === cycle.id
            : cycle.start_date <= m.occurred_on && m.occurred_on <= cycle.end_date,
        )
        .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));
      const opening_cents =
        goal.initial_balance_cents +
        sum(
          all.filter((m) =>
            m.cycle_id ? before.some((c) => c.id === m.cycle_id) : m.occurred_on < cycle.start_date,
          ),
        );
      const pendingIn = (c: Cycle) => {
        const { planned_cents, deposited_cents } = goalCycleTotals(goal.id, c.id);
        return c.status === 'closed' ? 0 : Math.max(planned_cents - deposited_cents, 0);
      };
      const closing_cents = opening_cents + sum(movements);
      return {
        goal_id: goal.id,
        name: goal.name,
        color: goal.color,
        archived_at: goal.archived_at,
        target_cents: goal.target_cents,
        target_date: goal.target_date,
        opening_cents,
        ...goalCycleTotals(goal.id, cycle.id),
        pending_cents: pendingIn(cycle),
        adjusted_cents: sum(movements.filter((m) => m.kind === 'adjustment')),
        closing_cents,
        expected_closing_cents: [...before, cycle].reduce(
          (total, c) => total + pendingIn(c),
          closing_cents,
        ),
        movements: movements.map(unscoped),
      };
    })
    .filter((g) => !g.archived_at || g.planned_cents > 0 || g.movements.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return { items };
}

/** Reservas (BE-124). */
export const goalHandlers: RequestHandler[] = [
  http.get(wsUrl('/goals'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const archived = new URL(request.url).searchParams.get('include_archived') === 'true';
    const body: GoalList = {
      items: goalsOf(auth.ws)
        .filter((g) => archived || !g.archived_at)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        .map(goalView),
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/goals'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createGoalSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    if (db.goals.some((g) => g.id === body.id)) return errorResponse(409, 'DUPLICATE_ID');
    if (nameTaken(auth.ws, body.name)) return duplicateName();
    const row: DbGoal = {
      workspace_id: auth.ws,
      id: body.id ?? crypto.randomUUID(),
      name: body.name,
      target_cents: body.target_cents ?? null,
      initial_balance_cents: body.initial_balance_cents ?? 0,
      monthly_contribution_cents: body.monthly_contribution_cents ?? 0,
      target_date: body.target_cents ? (body.target_date ?? null) : null,
      color: body.color ?? null,
      notes: body.notes ?? null,
      archived_at: null,
    };
    db.goals.push(row);
    if (body.apply_to_open_cycles ?? true) applyGoalToOpenCycles(row);
    return created(goalView(row), `/v1/workspaces/${auth.ws}/goals/${row.id}`);
  }),

  http.get(wsUrl('/goals/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const row = goalsOf(auth.ws).find((g) => g.id === params.id);
    return row ? HttpResponse.json(goalView(row)) : notFound();
  }),

  http.patch(wsUrl('/goals/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, updateGoalSchema);
    if ('error' in parsed) return parsed.error;
    const row = goalsOf(auth.ws).find((g) => g.id === params.id);
    if (!row) return notFound();
    const { archived, apply_to_open_cycles: apply = true, ...changes } = parsed.data;
    const next: DbGoal = {
      ...row,
      ...changes,
      archived_at: archived === false ? null : row.archived_at,
    };
    if (next.target_cents === null) next.target_date = null;
    if (!next.archived_at && nameTaken(auth.ws, next.name, row.id)) return duplicateName();
    if (goalView(next).balance_cents < 0) {
      return businessRule('insufficient_goal_balance', {
        field: 'initial_balance_cents',
        balance_cents: goalView(row).balance_cents,
      });
    }
    const replan =
      next.target_cents !== row.target_cents ||
      next.initial_balance_cents !== row.initial_balance_cents ||
      next.monthly_contribution_cents !== row.monthly_contribution_cents ||
      (row.archived_at !== null && next.archived_at === null);
    Object.assign(row, next);
    if (apply && replan && !row.archived_at) applyGoalToOpenCycles(row);
    return HttpResponse.json(goalView(row));
  }),

  http.delete(wsUrl('/goals/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = goalsOf(auth.ws).find((g) => g.id === params.id);
    if (!row) return notFound();
    row.archived_at ??= now();
    dropOpenPlans(row);
    return noContent();
  }),

  http.get(wsUrl('/goals/:id/movements'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!goalsOf(auth.ws).some((g) => g.id === params.id)) return notFound();
    const q = new URL(request.url).searchParams;
    const limit = Number(q.get('limit') ?? 100);
    const offset = Number(atob(q.get('cursor') ?? btoa('0')));
    const all = db.goalMovements
      .filter((m) => m.goal_id === params.id)
      .sort(
        (a, b) =>
          b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
      );
    const body: GoalMovementList = {
      items: all.slice(offset, offset + limit).map(unscoped),
      next_cursor: offset + limit < all.length ? btoa(String(offset + limit)) : null,
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/goals/:id/movements'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createGoalMovementSchema);
    if ('error' in parsed) return parsed.error;
    const goal = goalsOf(auth.ws).find((g) => g.id === params.id);
    if (!goal) return notFound();
    if (goal.archived_at) return businessRule('archived_reference', { field: 'goal_id' });
    const { data: body } = parsed;
    if (db.goalMovements.some((m) => m.id === body.id)) return errorResponse(409, 'DUPLICATE_ID');
    const occurred_on = body.occurred_on ?? todayIn(auth.user.timezone);
    const cycle = db.cycles.find(
      (c) =>
        c.workspace_id === auth.ws &&
        (body.cycle_id
          ? c.id === body.cycle_id
          : c.start_date <= occurred_on && occurred_on <= c.end_date),
    );
    if (!cycle) return businessRule('no_cycle_for_date', { field: 'occurred_on' });
    if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    const totals = goalCycleTotals(goal.id, cycle.id);
    const amount_cents =
      body.amount_cents ?? Math.max(totals.planned_cents - totals.deposited_cents, 0);
    if (amount_cents === 0) return businessRule('nothing_to_contribute', { field: 'fulfill_plan' });
    if (amount_cents < 0 && goalBalance(goal) + amount_cents < 0) {
      return businessRule('insufficient_goal_balance', {
        field: 'amount_cents',
        balance_cents: goalBalance(goal),
      });
    }
    const movement = {
      id: body.id ?? crypto.randomUUID(),
      goal_id: goal.id,
      kind: 'transfer' as const,
      cycle_id: cycle.id,
      amount_cents,
      occurred_on,
      notes: body.notes ?? null,
      created_at: now(),
    };
    db.goalMovements.push({ ...movement, workspace_id: auth.ws });
    const response: CreatedGoalMovement = { movement, goal: goalView(goal) };
    return created(response, `/v1/workspaces/${auth.ws}/goal-movements/${movement.id}`);
  }),

  /** Ajuste do saldo, fora de qualquer ciclo (BE-215). */
  http.put(wsUrl('/goals/:id/balance'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, putGoalBalanceSchema);
    if ('error' in parsed) return parsed.error;
    const goal = goalsOf(auth.ws).find((g) => g.id === params.id);
    if (!goal) return notFound();
    if (goal.archived_at) return businessRule('archived_reference', { field: 'goal_id' });
    const amount_cents = parsed.data.balance_cents - goalBalance(goal);
    if (amount_cents !== 0) {
      db.goalMovements.push({
        workspace_id: auth.ws,
        id: crypto.randomUUID(),
        goal_id: goal.id,
        kind: 'adjustment',
        cycle_id: null,
        amount_cents,
        occurred_on: todayIn(auth.user.timezone),
        notes: null,
        created_at: now(),
      });
    }
    return HttpResponse.json(goalView(goal));
  }),

  http.get(wsUrl('/cycles/:id/goals'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    return cycle ? HttpResponse.json(cycleGoals(auth.ws, cycle)) : notFound();
  }),

  /** O planejado só daquele ciclo (BE-126). */
  http.put(wsUrl('/cycles/:id/goals/:goalId/plan'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, putGoalPlanSchema);
    if ('error' in parsed) return parsed.error;
    const goal = goalsOf(auth.ws).find((g) => g.id === params.goalId);
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!goal || !cycle) return notFound();
    if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    if (goal.archived_at) return businessRule('archived_reference', { field: 'goal_id' });
    putPlan(auth.ws, goal.id, cycle.id, parsed.data.planned_cents);
    const { planned_cents, deposited_cents } = goalCycleTotals(goal.id, cycle.id);
    const body: GoalPlan = {
      goal_id: goal.id,
      cycle_id: cycle.id,
      planned_cents,
      deposited_cents,
      pending_cents: Math.max(planned_cents - deposited_cents, 0),
    };
    return HttpResponse.json(body);
  }),

  http.delete(wsUrl('/goal-movements/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.goalMovements.find((m) => m.workspace_id === auth.ws && m.id === params.id);
    if (!row) return notFound();
    if (db.cycles.find((c) => c.id === row.cycle_id)?.status === 'closed') {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    const { balance_cents } = goalView(db.goals.find((g) => g.id === row.goal_id)!);
    if (row.amount_cents > 0 && balance_cents < row.amount_cents) {
      return businessRule('insufficient_goal_balance', { balance_cents });
    }
    db.goalMovements = db.goalMovements.filter((m) => m !== row);
    return noContent();
  }),
];
