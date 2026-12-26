import { http, HttpResponse, type RequestHandler } from 'msw';
import type { CycleComparison } from '@/features/reports/types';
import { monthsBetween } from '@/lib/dates';
import { db, inWorkspace } from '../db';
import { categoryTotals } from './cycle-views';
import { access, errorResponse, wsUrl } from './shared';

const invalid = (field: string) =>
  errorResponse(400, 'VALIDATION_ERROR', [{ field, issue: 'invalid' }]);

export const reportHandlers: RequestHandler[] = [
  /** Comparação entre ciclos (BE-161): `last` só traz os já começados; `from`/`to`, todos. */
  http.get(wsUrl('/reports/cycles'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const query = new URL(request.url).searchParams;
    const share = query.get('share') === 'total' ? 'total' : 'mine';
    const groupBy = query.get('group_by') === 'parent' ? 'parent' : 'category';
    const from = query.get('from');
    const to = query.get('to');
    const last = Number(query.get('last') ?? 6);
    if (Boolean(from) !== Boolean(to) || (from && query.has('last'))) return invalid('from');
    if (from && to && (monthsBetween(from, to) < 0 || monthsBetween(from, to) > 23)) {
      return invalid('to');
    }
    if (!(last >= 1 && last <= 24)) return invalid('last');

    const all = inWorkspace(db.cycles, auth.ws).sort((a, b) =>
      a.reference_month.localeCompare(b.reference_month),
    );
    const cycles =
      from && to
        ? all.filter((c) => c.reference_month >= from && c.reference_month <= to)
        : all.filter((c) => c.status !== 'planned').slice(-last);
    const field = share === 'mine' ? 'my_amount_cents' : 'amount_cents';
    const totals = cycles.map((c) => categoryTotals(auth.ws, c.id, { share, groupBy }).items);
    const started = cycles.filter((c) => c.status !== 'planned').length;
    const ids = [...new Set(totals.flat().map((i) => i.category_id))];

    const body: CycleComparison = {
      share,
      cycles: cycles.map((c, i) => {
        const income = inWorkspace(db.transactions, auth.ws)
          .filter((t) => t.cycle_id === c.id && t.type === 'income')
          .reduce((sum, t) => sum + t[field], 0);
        const expense = totals[i]!.reduce((sum, item) => sum + item[field], 0);
        return {
          id: c.id,
          label: c.label,
          reference_month: c.reference_month,
          status: c.status,
          income_cents: income,
          expense_cents: expense,
          net_cents: income - expense,
        };
      }),
      categories: ids
        .map((id) => {
          const found = totals.flat().find((i) => i.category_id === id)!;
          const values = totals.map((t) => t.find((i) => i.category_id === id)?.[field] ?? 0);
          const startedSum = values.reduce(
            (sum, v, i) => (cycles[i]!.status === 'planned' ? sum : sum + v),
            0,
          );
          return {
            category_id: id,
            name: found.name,
            color: found.color,
            values_cents: values,
            total_cents: values.reduce((sum, v) => sum + v, 0),
            average_cents: started === 0 ? 0 : Math.round(startedSum / started),
          };
        })
        .sort((a, b) => b.total_cents - a.total_cents),
    };
    return HttpResponse.json(body);
  }),
];
