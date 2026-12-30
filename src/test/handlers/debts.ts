import { http, HttpResponse, type RequestHandler } from 'msw';
import type {
  Debt,
  DebtDetail,
  DebtItem,
  SharedPrepaidCardList,
  SharedPrepaidMovementList,
} from '@/features/debts/types';
import { todayIn } from '@/lib/dates';
import type { Transaction } from '@/features/transactions/types';
import { db, inWorkspace, type DbUser } from '../db';
import {
  isPersonEntry,
  personCycleBalances,
  personTotal,
  settledByPerson,
} from '../person-balances';
import { prepaidView } from './prepaid';
import { apiUrl, errorResponse, notFound, userFromRequest } from './shared';

/** Os cadastros ligados ao usuário, em espaços ativos. */
const linkedTo = (user: DbUser) =>
  db.personLinks
    .filter((link) => link.user_id === user.id)
    .flatMap((link) => {
      const person = db.people.find((p) => p.id === link.person_id);
      const workspace = db.workspaces.find((w) => w.id === person?.workspace_id);
      return person && workspace && !workspace.archived_at ? [{ person, workspace }] : [];
    });

type Linked = ReturnType<typeof linkedTo>[number];

const header = ({ person, workspace }: Linked) => ({
  person_id: person.id,
  owner_name: inWorkspace(db.people, workspace.id).find((p) => p.is_self)?.name ?? '',
  workspace_name: workspace.name,
  total_balance_cents: personTotal(workspace.id, person.id),
});

/** Os itens de um ciclo com o sinal de quem lê, e nada além da parte da pessoa. */
function itemsOf({ person, workspace }: Linked, cycleId: string): DebtItem[] {
  const ws = workspace.id;
  const label = (id: string) => db.cycles.find((c) => c.id === id)?.label ?? '';
  const none = {
    is_paid: false,
    installment_number: null,
    installments_count: null,
    is_recurring: false,
  };
  const of = (t: Transaction) => ({
    occurred_on: t.occurred_on,
    description: t.description,
    is_paid: false,
    installment_number: t.installment_number,
    installments_count: t.installments_count,
    is_recurring: t.recurring_template_id !== null,
  });
  const inCycle = inWorkspace(db.transactions, ws).filter((t) => t.cycle_id === cycleId);
  const carryovers = db.carryovers.filter(
    (k) => k.workspace_id === ws && k.person_id === person.id,
  );
  const middle: DebtItem[] = [
    ...inCycle
      .filter((t) => !t.paid_by_person_id)
      .flatMap((t) =>
        t.shares
          .filter((s) => s.person_id === person.id)
          .map((s) => ({ ...of(t), kind: 'share' as const, amount_cents: s.amount_cents })),
      ),
    ...inCycle
      .filter((t) => t.paid_by_person_id === person.id)
      .map((t) => ({ ...of(t), kind: 'paid_by_me' as const, amount_cents: -t.my_amount_cents })),
    ...inCycle
      .filter((t) => t.counterparty_person_id === person.id && isPersonEntry(ws, t))
      .map((t) => ({
        ...of(t),
        kind: t.type === 'income' ? ('charge' as const) : ('credit' as const),
        amount_cents: t.type === 'income' ? t.amount_cents : -t.amount_cents,
        is_paid: t.settled_at !== null || settledByPerson(ws, t),
      })),
    ...inWorkspace(db.settlements, ws)
      .filter((s) => s.cycle_id === cycleId && s.person_id === person.id)
      .map((s) => ({
        ...none,
        kind: 'payment' as const,
        occurred_on: s.settled_on,
        description: null,
        amount_cents: -s.amount_cents,
        is_paid: true,
      })),
  ];
  middle.sort((a, b) => (a.occurred_on ?? '').localeCompare(b.occurred_on ?? ''));
  const carried = (kind: 'carried_in' | 'carried_out'): DebtItem[] =>
    carryovers
      .filter((k) => (kind === 'carried_in' ? k.to_cycle_id : k.from_cycle_id) === cycleId)
      .map((k) => ({
        ...none,
        kind,
        occurred_on: null,
        description: label(kind === 'carried_in' ? k.from_cycle_id : k.to_cycle_id),
        amount_cents: kind === 'carried_in' ? k.amount_cents : -k.amount_cents,
      }));
  return [...carried('carried_in'), ...middle, ...carried('carried_out')];
}

/** Os cartões ativos que a pessoa ligada pode ver, com o que o dono escolheu mostrar (BE-205). */
const sharedCards = ({ person, workspace }: Linked) =>
  db.prepaidShares
    .filter((s) => s.person_id === person.id)
    .flatMap((share) => {
      const card = db.prepaidCards.find((c) => c.id === share.card_id);
      return card && card.workspace_id === workspace.id && !card.archived_at
        ? [{ card, show_movements: share.show_movements }]
        : [];
    });

/** O que eu devo (BE-183): só o que é da pessoa ligada ao usuário. */
export const debtHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/debts'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const items = linkedTo(user).map((linked): Debt => {
      const ws = linked.workspace.id;
      const open = inWorkspace(db.cycles, ws).find((c) => c.status === 'open');
      const [row] = open
        ? personCycleBalances(ws, { personId: linked.person.id, cycleId: open.id })
        : [];
      return {
        ...header(linked),
        current_cycle: open
          ? {
              cycle_id: open.id,
              label: open.label,
              balance_cents: row?.balance_cents ?? 0,
              pending_cents: row?.pending_cents ?? 0,
            }
          : null,
      };
    });
    items.sort((a, b) => a.owner_name.localeCompare(b.owner_name));
    return HttpResponse.json({ items });
  }),

  http.get(apiUrl('/v1/debts/:personId'), ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const linked = linkedTo(user).find(({ person }) => person.id === params.personId);
    if (!linked) return notFound();
    const ws = linked.workspace.id;
    const cycles = personCycleBalances(ws, { personId: linked.person.id })
      .map((b) => {
        const cycle = db.cycles.find((c) => c.id === b.cycle_id)!;
        return {
          cycle_id: cycle.id,
          label: cycle.label,
          reference_month: cycle.reference_month,
          status: cycle.status,
          owed_cents: b.owed_cents,
          owed_to_me_cents: b.i_owe_cents,
          paid_cents: b.received_cents,
          received_cents: b.paid_cents,
          carried_in_cents: b.carried_in_cents,
          carried_out_cents: b.carried_out_cents,
          balance_cents: b.balance_cents,
          agreed_cents: b.agreed_cents,
          forecast_in_cents: b.forecast_in_cents,
          deferred_cents: b.deferred_cents,
          pending_cents: b.pending_cents,
        };
      })
      .sort((a, b) => b.reference_month.localeCompare(a.reference_month));
    const cycleId = new URL(request.url).searchParams.get('cycle_id');
    if (cycleId && !cycles.some((c) => c.cycle_id === cycleId)) return notFound();
    const body: DebtDetail = {
      ...header(linked),
      cycles,
      ...(cycleId && { items: itemsOf(linked, cycleId) }),
    };
    return HttpResponse.json(body);
  }),

  http.get(apiUrl('/v1/debts/:personId/prepaid-cards'), ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const linked = linkedTo(user).find(({ person }) => person.id === params.personId);
    if (!linked) return notFound();
    const today = todayIn(user.timezone);
    const items: SharedPrepaidCardList['items'] = sharedCards(linked)
      .map(({ card, show_movements }) => {
        const view = prepaidView(card, today);
        // Só estes campos: o valor da recarga e a última conferência não chegam a quem é de fora.
        return {
          id: view.id,
          name: view.name,
          color: view.color,
          balance_cents: view.balance_cents,
          next_topup_on: view.next_topup_on,
          overdue_topup_on: view.overdue_topup_on,
          per_day_cents: view.per_day_cents,
          show_movements,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return HttpResponse.json({ items });
  }),

  http.get(apiUrl('/v1/debts/:personId/prepaid-cards/:cardId/movements'), ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const linked = linkedTo(user).find(({ person }) => person.id === params.personId);
    const shared = linked && sharedCards(linked).find(({ card }) => card.id === params.cardId);
    if (!shared?.show_movements) return notFound();
    const body: SharedPrepaidMovementList = {
      items: db.prepaidMovements
        .filter((m) => m.card_id === shared.card.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(({ id, kind, amount_cents, occurred_on, description }) => ({
          id,
          kind,
          amount_cents,
          occurred_on,
          description,
        })),
      next_cursor: null,
    };
    return HttpResponse.json(body);
  }),
];
