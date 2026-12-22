import { http, HttpResponse, type RequestHandler } from 'msw';
import { createGoalSchema, updateGoalSchema } from '@/features/goals/schemas';
import type { Goal, GoalList, GoalMovementList } from '@/features/goals/types';
import { addMonths, monthsBetween } from '@/lib/dates';
import { db, unscoped, type DbGoal } from '../db';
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
export function goalView({ workspace_id, ...row }: DbGoal): Goal {
  const balance_cents = db.goalMovements
    .filter((m) => m.goal_id === row.id)
    .reduce((sum, m) => sum + m.amount_cents, row.initial_balance_cents);
  const remaining_cents = Math.max(row.target_cents - balance_cents, 0);
  const month = currentReferenceMonth(workspace_id);
  let months_left: number | null = 0;
  if (remaining_cents > 0) {
    const monthly = row.monthly_contribution_cents;
    months_left = monthly > 0 ? Math.ceil(remaining_cents / monthly) : null;
  }
  let suggested: number | null = null;
  if (row.target_date) {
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
      target_cents: body.target_cents,
      initial_balance_cents: body.initial_balance_cents ?? 0,
      monthly_contribution_cents: body.monthly_contribution_cents ?? 0,
      target_date: body.target_date ?? null,
      color: body.color ?? null,
      notes: body.notes ?? null,
      archived_at: null,
    };
    db.goals.push(row);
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
    const { archived, apply_to_open_cycles, ...changes } = parsed.data;
    void apply_to_open_cycles; // O planejado dos ciclos entra nos mocks no FE-094.
    const next: DbGoal = {
      ...row,
      ...changes,
      archived_at: archived === false ? null : row.archived_at,
    };
    if (!next.archived_at && nameTaken(auth.ws, next.name, row.id)) return duplicateName();
    if (goalView(next).balance_cents < 0) {
      return businessRule('insufficient_goal_balance', {
        field: 'initial_balance_cents',
        balance_cents: goalView(row).balance_cents,
      });
    }
    Object.assign(row, next);
    return HttpResponse.json(goalView(row));
  }),

  http.delete(wsUrl('/goals/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = goalsOf(auth.ws).find((g) => g.id === params.id);
    if (!row) return notFound();
    row.archived_at ??= now();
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
