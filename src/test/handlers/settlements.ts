import { http, HttpResponse, type RequestHandler } from 'msw';
import type { PersonBalances, Settlement } from '@/features/settlements/types';
import { db, inWorkspace } from '../db';
import { newestSettlement, personCycleBalances, personName, personTotal } from '../person-balances';
import { access, errorResponse, noContent, notFound, wsUrl } from './shared';

const withName = (ws: string, s: Settlement): Settlement => ({
  ...s,
  person_name: personName(ws, s.person_id),
});

/** Acertos e saldos (M6 do backend): o extrato da pessoa (BE-103) e excluir acerto (BE-102). */
export const settlementHandlers: RequestHandler[] = [
  http.get(wsUrl('/people/:id/balances'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const person = inWorkspace(db.people, auth.ws).find((p) => p.id === params.id);
    if (!person) return notFound();
    const query = new URL(request.url).searchParams;
    const cycles = inWorkspace(db.cycles, auth.ws);
    const cycleId = query.get('cycle_id');
    if (cycleId && !cycles.some((c) => c.id === cycleId)) return notFound();

    const body: PersonBalances = {
      person: { id: person.id, name: person.name },
      total_balance_cents: personTotal(auth.ws, person.id),
      cycles: personCycleBalances(auth.ws, { personId: person.id })
        .filter((b) => query.get('include_zero') === 'true' || b.balance_cents !== 0)
        .map((b) => {
          const cycle = cycles.find((c) => c.id === b.cycle_id)!;
          return {
            cycle_id: b.cycle_id,
            label: cycle.label,
            reference_month: cycle.reference_month,
            status: cycle.status,
            owed_cents: b.owed_cents,
            settled_cents: b.settled_cents,
            balance_cents: b.balance_cents,
          };
        })
        .sort((a, b) => b.reference_month.localeCompare(a.reference_month)),
    };
    if (cycleId) {
      body.detail = {
        cycle_id: cycleId,
        shares: inWorkspace(db.transactions, auth.ws)
          .filter((t) => t.cycle_id === cycleId)
          .flatMap((t) =>
            t.shares
              .filter((s) => s.person_id === person.id)
              .map((s) => ({
                transaction_id: t.id,
                description: t.description,
                occurred_on: t.occurred_on,
                amount_cents: t.amount_cents,
                share_cents: s.amount_cents,
              })),
          )
          .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)),
        settlements: inWorkspace(db.settlements, auth.ws)
          .filter((s) => s.cycle_id === cycleId && s.person_id === person.id)
          .map((s) => withName(auth.ws, s))
          .sort(newestSettlement),
      };
    }
    return HttpResponse.json(body);
  }),

  http.delete(wsUrl('/settlements/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.settlements.find((s) => s.workspace_id === auth.ws && s.id === params.id);
    if (!row) return notFound();
    if (db.cycles.find((c) => c.id === row.cycle_id)?.status === 'closed') {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    db.settlements = db.settlements.filter((s) => s !== row);
    return noContent();
  }),
];
