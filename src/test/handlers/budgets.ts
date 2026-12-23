import { http, HttpResponse, type RequestHandler } from 'msw';
import { putBudgetSchema } from '@/features/budgets/schemas';
import type { Budget, BudgetList, CycleBudget, CycleBudgets } from '@/features/budgets/types';
import type { Category } from '@/features/categories/types';
import { db, inWorkspace } from '../db';
import {
  access,
  businessRule,
  errorResponse,
  noContent,
  notFound,
  parseBody,
  wsUrl,
} from './shared';

/** Nome, código, cor (a da filha sem cor é a do pai) e pai, como as listas de orçamentos mostram. */
function categoryFields(ws: string, id: string) {
  const all = inWorkspace<Category>(db.categories, ws);
  const { name, code, color, parent_id } = all.find((c) => c.id === id)!;
  const inherited = all.find((c) => c.id === parent_id)?.color ?? null;
  return { name, code, color: color ?? inherited, parent_id };
}

const byCategoryOrder = (ws: string) => {
  const order = new Map(inWorkspace<Category>(db.categories, ws).map((c) => [c.id, c.sort_order]));
  return (a: { category_id: string }, b: { category_id: string }) =>
    order.get(a.category_id)! - order.get(b.category_id)!;
};

const budgetsOf = (ws: string, cycleId: string | null) =>
  db.budgets.filter((b) => b.workspace_id === ws && b.cycle_id === cycleId);

/** Situação do gasto contra o limite, pelos centavos (BE-122). */
function usage(limit: number, spent: number) {
  const remaining_cents = limit - spent;
  if (spent <= 0) return { remaining_cents, percent: 0, status: 'ok' as const };
  if (limit === 0) return { remaining_cents, percent: 1, status: 'over' as const };
  const status = spent > limit ? 'over' : spent * 100 >= limit * 80 ? 'near' : 'ok';
  return { remaining_cents, percent: Math.round((spent / limit) * 1000) / 1000, status } as const;
}

const STATUS_ORDER = { over: 0, near: 1, ok: 2 };

/**
 * `GET {ws}/cycles/{id}/budgets` (BE-122): a minha parte do gasto; o pai soma as filhas. Ciclo
 * fechado só tem os limites guardados nele (BE-136).
 */
export function cycleBudgets(ws: string, cycleId: string): CycleBudgets {
  const own = budgetsOf(ws, cycleId);
  const closed = db.cycles.find((c) => c.id === cycleId)?.status === 'closed';
  const defaults = closed ? [] : budgetsOf(ws, null);
  const limits = [
    ...own,
    ...defaults.filter((d) => !own.some((o) => o.category_id === d.category_id)),
  ].sort(byCategoryOrder(ws));
  const categories = inWorkspace<Category>(db.categories, ws);
  const expenses = inWorkspace(db.transactions, ws).filter(
    (tx) => tx.cycle_id === cycleId && tx.type === 'expense',
  );
  const items = limits
    .map((b): CycleBudget => {
      const spent = expenses
        .filter(
          (tx) =>
            tx.category_id === b.category_id ||
            categories.find((c) => c.id === tx.category_id)?.parent_id === b.category_id,
        )
        .reduce((sum, tx) => sum + tx.my_amount_cents, 0);
      return {
        category_id: b.category_id,
        ...categoryFields(ws, b.category_id),
        limit_cents: b.amount_cents,
        is_override: b.cycle_id !== null,
        spent_cents: spent,
        ...usage(b.amount_cents, spent),
      };
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.percent - a.percent);
  const counted = items.filter(
    (i) => !i.parent_id || !limits.some((l) => l.category_id === i.parent_id),
  );
  const sum = (field: 'limit_cents' | 'spent_cents' | 'remaining_cents') =>
    counted.reduce((total, i) => total + i[field], 0);
  return {
    items,
    totals: {
      limit_cents: sum('limit_cents'),
      spent_cents: sum('spent_cents'),
      remaining_cents: sum('remaining_cents'),
    },
  };
}

/** Ao fechar, cada limite padrão vira o do ciclo, se ele ainda não tem um (D-008). */
export function freezeBudgets(ws: string, cycleId: string): void {
  const own = new Set(budgetsOf(ws, cycleId).map((b) => b.category_id));
  db.budgets.push(
    ...budgetsOf(ws, null)
      .filter((b) => !own.has(b.category_id))
      .map((b) => ({ ...b, cycle_id: cycleId })),
  );
}

/** Ciclo que aceita escrita, ou a resposta de erro. Sem ciclo, é o limite padrão. */
function cycleError(ws: string, cycleId: string | null) {
  if (cycleId === null) return null;
  const cycle = db.cycles.find((c) => c.workspace_id === ws && c.id === cycleId);
  if (!cycle) {
    return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'cycle_id', issue: 'not_found' }]);
  }
  return cycle.status === 'closed' ? errorResponse(409, 'CYCLE_CLOSED') : null;
}

/** Orçamentos por categoria (BE-121) e gasto contra limite no ciclo (BE-122). */
export const budgetHandlers: RequestHandler[] = [
  http.get(wsUrl('/budgets'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const cycleId = new URL(request.url).searchParams.get('cycle_id');
    const body: BudgetList = {
      items: budgetsOf(auth.ws, cycleId)
        .sort(byCategoryOrder(auth.ws))
        .map(({ category_id, cycle_id, amount_cents }) => ({
          category_id,
          cycle_id,
          amount_cents,
          ...categoryFields(auth.ws, category_id),
        })),
    };
    return HttpResponse.json(body);
  }),

  http.put(wsUrl('/budgets/:categoryId'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, putBudgetSchema);
    if ('error' in parsed) return parsed.error;
    const { amount_cents, cycle_id = null } = parsed.data;
    const category = inWorkspace<Category>(db.categories, auth.ws).find(
      (c) => c.id === params.categoryId,
    );
    if (!category) return notFound();
    if (category.archived_at) return businessRule('archived_reference', { field: 'category_id' });
    if (category.scope === 'income') {
      return businessRule('category_scope_mismatch', { field: 'category_id' });
    }
    const error = cycleError(auth.ws, cycle_id);
    if (error) return error;
    const row = budgetsOf(auth.ws, cycle_id).find((b) => b.category_id === category.id);
    if (row) row.amount_cents = amount_cents;
    else {
      db.budgets.push({
        workspace_id: auth.ws,
        category_id: category.id,
        cycle_id,
        amount_cents,
      });
    }
    const body: Budget = { category_id: category.id, cycle_id, amount_cents };
    return HttpResponse.json(body);
  }),

  http.delete(wsUrl('/budgets/:categoryId'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    if (!inWorkspace(db.categories, auth.ws).some((c) => c.id === params.categoryId)) {
      return notFound();
    }
    const cycleId = new URL(request.url).searchParams.get('cycle_id');
    const error = cycleError(auth.ws, cycleId);
    if (error) return error;
    const gone = budgetsOf(auth.ws, cycleId).find((b) => b.category_id === params.categoryId);
    db.budgets = db.budgets.filter((b) => b !== gone);
    return noContent();
  }),

  http.get(wsUrl('/cycles/:id/budgets'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    return HttpResponse.json(cycleBudgets(auth.ws, String(params.id)));
  }),
];
