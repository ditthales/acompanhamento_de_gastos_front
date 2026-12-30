import { http, HttpResponse, type PathParams, type RequestHandler } from 'msw';
import { createSettlementSchema, putAgreementSchema } from '@/features/settlements/schemas';
import type { Agreement, PersonBalances, Settlement } from '@/features/settlements/types';
import type { Transaction } from '@/features/transactions/types';
import { db, inWorkspace, type DbAgreement } from '../db';
import {
  deferredCents,
  isPersonEntry,
  newestSettlement,
  personCycleAmounts,
  personCycleBalances,
  personName,
  personTotal,
  settledByPerson,
} from '../person-balances';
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

const withName = (ws: string, s: Settlement): Settlement => ({
  ...s,
  person_name: personName(ws, s.person_id),
});

/** Quem edita, o ciclo (não fechado) e a pessoa das rotas do combinado, ou o erro. */
function agreementTarget(request: Request, params: PathParams) {
  const auth = access(request, params.ws, 'editor');
  if ('error' in auth) return auth;
  const cycle = inWorkspace(db.cycles, auth.ws).find((c) => c.id === params.id);
  const person = inWorkspace(db.people, auth.ws).find((p) => p.id === params.personId);
  if (!cycle || !person) return { error: notFound() };
  if (cycle.status === 'closed') return { error: errorResponse(409, 'CYCLE_CLOSED') };
  return { ws: auth.ws, cycle, person };
}

const withoutAgreement = (ids: Omit<DbAgreement, 'amount_cents'>) =>
  db.agreements.filter(
    (a) =>
      a.workspace_id !== ids.workspace_id ||
      a.cycle_id !== ids.cycle_id ||
      a.person_id !== ids.person_id,
  );

/**
 * Acertos e saldos: o extrato da pessoa (BE-103), registrar e excluir acerto (BE-101, BE-102) e o
 * valor combinado (BE-114).
 */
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
        .filter(
          (b) =>
            query.get('include_zero') === 'true' ||
            cycles.some((c) => c.id === b.cycle_id && c.status === 'open') ||
            // Zerado por transferência ou só com previsão continua visível (BE-115).
            [b.balance_cents, b.carried_in_cents, b.carried_out_cents, b.forecast_in_cents].some(
              (cents) => cents !== 0,
            ),
        )
        .map((b) => {
          const cycle = cycles.find((c) => c.id === b.cycle_id)!;
          return {
            cycle_id: b.cycle_id,
            label: cycle.label,
            reference_month: cycle.reference_month,
            status: cycle.status,
            ...personCycleAmounts(b),
          };
        })
        .sort((a, b) => b.reference_month.localeCompare(a.reference_month)),
    };
    if (cycleId) {
      const month = (id: string) => cycles.find((c) => c.id === id)?.reference_month ?? '';
      const carried = db.carryovers
        .filter((k) => k.workspace_id === auth.ws && k.person_id === person.id)
        .sort((a, b) => month(a.from_cycle_id).localeCompare(month(b.from_cycle_id)));
      const transfer = (k: (typeof carried)[number], direction: 'in' | 'out') => {
        const other = direction === 'in' ? k.from_cycle_id : k.to_cycle_id;
        return {
          direction,
          cycle: { id: other, label: cycles.find((c) => c.id === other)?.label ?? '' },
          amount_cents: k.amount_cents,
        };
      };
      const entries = (type: Transaction['type']) =>
        inWorkspace(db.transactions, auth.ws)
          .filter(
            (t) =>
              t.cycle_id === cycleId &&
              t.type === type &&
              t.counterparty_person_id === person.id &&
              isPersonEntry(auth.ws, t),
          )
          .map((t) => ({
            transaction_id: t.id,
            description: t.description,
            occurred_on: t.occurred_on,
            due_date: t.due_date,
            amount_cents: t.amount_cents,
            is_settled: t.settled_at !== null || settledByPerson(auth.ws, t),
            installment_number: t.installment_number,
            installments_count: t.installments_count,
            is_recurring: t.recurring_template_id !== null,
          }))
          .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));
      body.detail = {
        cycle_id: cycleId,
        shares: inWorkspace(db.transactions, auth.ws)
          .filter((t) => t.cycle_id === cycleId && !t.paid_by_person_id)
          .flatMap((t) =>
            t.shares
              .filter((s) => s.person_id === person.id)
              .map((s) => ({
                transaction_id: t.id,
                description: t.description,
                occurred_on: t.occurred_on,
                amount_cents: t.amount_cents,
                share_cents: s.amount_cents,
                installment_number: t.installment_number,
                installments_count: t.installments_count,
                is_recurring: t.recurring_template_id !== null,
              })),
          )
          .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)),
        settlements: inWorkspace(db.settlements, auth.ws)
          .filter((s) => s.cycle_id === cycleId && s.person_id === person.id)
          .map((s) => withName(auth.ws, s))
          .sort(newestSettlement),
        paid_by_person: inWorkspace(db.transactions, auth.ws)
          .filter((t) => t.cycle_id === cycleId && t.paid_by_person_id === person.id)
          .map((t) => ({
            transaction_id: t.id,
            description: t.description,
            occurred_on: t.occurred_on,
            amount_cents: t.amount_cents,
            my_amount_cents: t.my_amount_cents,
          }))
          .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)),
        incomes: entries('income'),
        expenses: entries('expense'),
        carryovers: [
          ...carried.filter((k) => k.to_cycle_id === cycleId).map((k) => transfer(k, 'in')),
          ...carried.filter((k) => k.from_cycle_id === cycleId).map((k) => transfer(k, 'out')),
        ],
      };
    }
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/settlements'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createSettlementSchema);
    if ('error' in body) return body.error;
    const { settle_balance, ...input } = body.data;
    if (input.id && db.settlements.some((s) => s.id === input.id)) {
      return errorResponse(409, 'DUPLICATE_ID', [{ field: 'id', issue: 'taken' }]);
    }
    const missing = (field: string) =>
      errorResponse(422, 'INVALID_REFERENCE', [{ field, issue: 'not_found' }]);
    const person = inWorkspace(db.people, auth.ws).find((p) => p.id === input.person_id);
    if (!person) return missing('person_id');
    if (person.is_self) return businessRule('self_person', { field: 'person_id' });
    if (person.archived_at) return businessRule('person_archived', { field: 'person_id' });
    const cycle = inWorkspace(db.cycles, auth.ws).find((c) => c.id === input.cycle_id);
    if (!cycle) return missing('cycle_id');
    if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    if (input.account_id) {
      const account = inWorkspace(db.accounts, auth.ws).find((a) => a.id === input.account_id);
      if (!account) return missing('account_id');
      if (account.archived_at) return businessRule('archived_reference', { field: 'account_id' });
    }
    const [current] = personCycleBalances(auth.ws, { personId: person.id, cycleId: cycle.id });
    const before = current?.balance_cents ?? 0;
    const amount = settle_balance ? before : (input.amount_cents ?? 0);
    if (amount === 0) return businessRule('nothing_to_settle', { field: 'settle_balance' });
    const settlement: Settlement = {
      id: input.id ?? crypto.randomUUID(),
      person_id: person.id,
      person_name: person.name,
      cycle_id: cycle.id,
      account_id: input.account_id ?? null,
      amount_cents: amount,
      settled_on: input.settled_on ?? now().slice(0, 10),
      notes: input.notes ?? null,
      created_at: now(),
    };
    db.settlements.push({ ...settlement, workspace_id: auth.ws });
    return created(
      { settlement, balance_after_cents: before - amount },
      `/v1/workspaces/${auth.ws}/settlements/${settlement.id}`,
    );
  }),

  /** Valor combinado com a pessoa no ciclo (BE-114). */
  http.put(wsUrl('/cycles/:id/people/:personId/agreement'), async ({ request, params }) => {
    const found = agreementTarget(request, params);
    if ('error' in found) return found.error;
    const { ws, cycle, person } = found;
    const parsed = await parseBody(request, putAgreementSchema);
    if ('error' in parsed) return parsed.error;
    if (person.is_self) return businessRule('self_person');
    if (person.archived_at) return businessRule('person_archived');
    const { amount_cents } = parsed.data;
    const ids = { workspace_id: ws, cycle_id: cycle.id, person_id: person.id };
    db.agreements = [...withoutAgreement(ids), { ...ids, amount_cents }];
    const [row] = personCycleBalances(ws, { personId: person.id, cycleId: cycle.id });
    const { balance_cents, forecast_in_cents, pending_cents } = personCycleAmounts(row);
    const body: Agreement = {
      person_id: person.id,
      cycle_id: cycle.id,
      agreed_cents: amount_cents,
      balance_cents,
      forecast_in_cents,
      pending_cents,
      deferred_cents: row ? deferredCents(row, amount_cents) : 0,
    };
    return HttpResponse.json(body);
  }),

  http.delete(wsUrl('/cycles/:id/people/:personId/agreement'), ({ request, params }) => {
    const found = agreementTarget(request, params);
    if ('error' in found) return found.error;
    const { ws, cycle, person } = found;
    db.agreements = withoutAgreement({
      workspace_id: ws,
      cycle_id: cycle.id,
      person_id: person.id,
    });
    return noContent();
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
