import { http, HttpResponse, type RequestHandler } from 'msw';
import type { CreateTransactionBody } from '@/features/transactions/schemas';
import { createTransactionSchema } from '@/features/transactions/schemas';
import type {
  Transaction,
  TransactionList,
  TransactionShare,
  TransactionTotals,
  UpdateTransactionBody,
} from '@/features/transactions/types';
import { dayInCycle } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { makeTransaction } from '../factories';
import { settledByPerson } from '../person-balances';
import { effectiveSettled } from './cycle-views';
import { inGeneralBudget } from './budgets';
import {
  access,
  businessRule,
  created,
  errorResponse,
  generatedShares,
  notFound,
  now,
  manualShares,
  parseBody,
  wsUrl,
  ruleShares,
} from './shared';

/**
 * Lançamentos (BE-070 a BE-072), o mínimo para `POST` seguido de `GET` funcionar. As contas do
 * servidor são simplificadas: as partes por regra usam o `ratio` dos participantes. As telas de
 * lançamentos (FE-050 a FE-054) acrescentam `PATCH`, `DELETE` e `settle`.
 */

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Ciclo fechado ou lançamento de cartão não se marcam por aqui. */
function settleGuard(ws: string, tx: Transaction): Response | null {
  const cycle = db.cycles.find((c) => c.id === tx.cycle_id);
  if (cycle?.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
  const account = db.accounts.find((a) => a.workspace_id === ws && a.id === tx.account_id);
  if (account?.kind === 'credit_card') return businessRule('settle_statement_instead');
  return null;
}

/** "Quem pagou" (BE-111): `null` é "eu", e o id de "eu" vale o mesmo. */
function payerId(id: string | null | undefined, ws: string): string | null {
  const self = inWorkspace(db.people, ws).find((p) => p.is_self);
  return !id || id === self?.id ? null : id;
}

/** As recusas do BE-111 num lançamento pago por outra pessoa. */
function paidByGuard(
  t: Pick<
    Transaction,
    'type' | 'account_id' | 'shares' | 'recurring_template_id' | 'split_rule_id'
  > & { payer: string; settled?: boolean },
  ws: string,
): Response | null {
  const person = inWorkspace(db.people, ws).find((p) => p.id === t.payer);
  const field = 'paid_by_person_id';
  if (!person) return errorResponse(422, 'INVALID_REFERENCE', [{ field, issue: 'not_found' }]);
  if (person.archived_at) return businessRule('archived_reference', { field });
  if (t.type === 'income') return businessRule('paid_by_requires_expense', { field });
  if (t.account_id) return businessRule('paid_by_with_account', { field: 'account_id' });
  if (t.recurring_template_id) return businessRule('paid_by_with_recurring', { field });
  if (t.settled === false) return businessRule('paid_by_always_settled', { field: 'settled' });
  const third = t.shares.findIndex((s) => s.person_id !== t.payer);
  if (third >= 0) {
    return businessRule('third_party_share', {
      field: t.split_rule_id ? 'split_rule_id' : `shares/${third}/person_id`,
    });
  }
  return null;
}

/** `occurred_on DESC, created_at DESC, id DESC`, como o backend. */
function byNewest(a: Transaction, b: Transaction): number {
  return (
    b.occurred_on.localeCompare(a.occurred_on) ||
    b.created_at.localeCompare(a.created_at) ||
    b.id.localeCompare(a.id)
  );
}

function totalsOf(items: Transaction[]): TransactionTotals {
  const sum = (field: 'amount_cents' | 'my_amount_cents', type: Transaction['type']) =>
    items.filter((t) => t.type === type).reduce((total, t) => total + t[field], 0);
  return {
    count: items.length,
    expense_cents: sum('amount_cents', 'expense'),
    income_cents: sum('amount_cents', 'income'),
    my_expense_cents: sum('my_amount_cents', 'expense'),
    my_income_cents: sum('my_amount_cents', 'income'),
  };
}

function matches(t: Transaction, q: URLSearchParams, ws: string): boolean {
  const accounts = q.getAll('account_id');
  if (accounts.length && !accounts.includes(t.account_id ?? 'none')) return false;
  const categories = q.getAll('category_id');
  if (categories.length) {
    // Categoria-pai traz as filhas.
    const parent = inWorkspace(db.categories, ws).find((c) => c.id === t.category_id)?.parent_id;
    const ids = [t.category_id ?? 'none', parent].filter(Boolean);
    if (!categories.some((c) => ids.includes(c))) return false;
  }
  const person = q.get('person_id');
  if (
    person &&
    t.paid_by_person_id !== person &&
    t.counterparty_person_id !== person &&
    !t.shares.some((s) => s.person_id === person)
  ) {
    return false;
  }
  const installments = q.get('installments');
  if (installments === 'only' && !t.installment_plan_id) return false;
  if (installments === 'exclude' && t.installment_plan_id) return false;
  if (q.get('budget') === 'general' && !inGeneralBudget(ws, t)) return false;
  const text = q.get('q');
  if (text && !fold(t.description).includes(fold(text))) return false;
  const from = q.get('from');
  const to = q.get('to');
  return (
    (!q.get('cycle_id') || t.cycle_id === q.get('cycle_id')) &&
    (!q.get('type') || t.type === q.get('type')) &&
    (q.get('pending_only') !== 'true' || !t.is_settled) &&
    (!from || t.occurred_on >= from) &&
    (!to || t.occurred_on <= to)
  );
}

/** Partes das outras pessoas: manuais, ou pela regra de divisão. */
function sharesOf(body: CreateTransactionBody, ws: string): TransactionShare[] | Response {
  if (body.split_rule_id) {
    const rule = inWorkspace(db.splitRules, ws).find((r) => r.id === body.split_rule_id);
    if (!rule)
      return errorResponse(422, 'INVALID_REFERENCE', [
        { field: 'split_rule_id', issue: 'not_found' },
      ]);
    return ruleShares(rule, body.amount_cents);
  }
  return manualShares(ws, body.shares ?? [], body.amount_cents);
}

function create(body: CreateTransactionBody, ws: string, userId: string): Transaction | Response {
  if (body.id && db.transactions.some((t) => t.id === body.id)) {
    return errorResponse(409, 'DUPLICATE_ID');
  }
  if (body.amount_cents < 0 && body.type !== 'expense') {
    return errorResponse(400, 'VALIDATION_ERROR', [
      { field: 'amount_cents', issue: 'negative only in expense' },
    ]);
  }
  if (body.split_rule_id && body.shares) return businessRule('split_and_shares');
  if (body.type === 'income' && (body.split_rule_id || body.shares?.length)) {
    return businessRule('income_cannot_be_split');
  }

  // Ciclo: o informado, ou o que contém a data (sugestão simplificada de BE-051).
  const cycles = inWorkspace(db.cycles, ws);
  const cycle = body.cycle_id
    ? cycles.find((c) => c.id === body.cycle_id)
    : cycles.find((c) => c.start_date <= body.occurred_on && body.occurred_on <= c.end_date);
  if (!cycle && body.cycle_id) {
    return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'cycle_id', issue: 'not_found' }]);
  }
  if (!cycle) {
    return businessRule('no_cycle_for_date', {
      reference_month: `${body.occurred_on.slice(0, 7)}-01`,
    });
  }
  if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');

  const account = body.account_id
    ? inWorkspace(db.accounts, ws).find((a) => a.id === body.account_id)
    : undefined;
  if (body.account_id && !account) {
    return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'account_id', issue: 'not_found' }]);
  }
  if (body.type === 'income' && account?.kind === 'credit_card') {
    return businessRule('income_on_credit_card', { field: 'account_id' });
  }

  // Pagamento (BE-071): cartão nunca; sem vencimento e sem `settled`, nasce pago.
  const isCard = account?.kind === 'credit_card';
  if (isCard && body.settled) return businessRule('settle_statement_instead');
  const payer = payerId(body.paid_by_person_id, ws);
  const settled = isCard ? false : payer !== null || (body.settled ?? !body.due_date);

  const shares = sharesOf(body, ws);
  if (shares instanceof Response) return shares;
  if (payer) {
    const refused = paidByGuard(
      {
        payer,
        type: body.type,
        account_id: body.account_id ?? null,
        shares,
        recurring_template_id: null,
        split_rule_id: body.split_rule_id ?? null,
        settled: body.settled,
      },
      ws,
    );
    if (refused) return refused;
  }
  const timestamp = now();

  return makeTransaction({
    ...(body.id ? { id: body.id } : {}),
    cycle_id: cycle.id,
    type: body.type,
    account_id: body.account_id ?? null,
    category_id: body.category_id ?? null,
    description: body.description,
    amount_cents: body.amount_cents,
    occurred_on: body.occurred_on,
    due_date: body.due_date ?? null,
    settled_at: settled ? timestamp : null,
    is_settled: settled,
    counterparty_person_id: body.counterparty_person_id ?? null,
    paid_by_person_id: payer,
    split_rule_id: body.split_rule_id ?? null,
    shares,
    my_amount_cents: body.amount_cents - shares.reduce((sum, s) => sum + s.amount_cents, 0),
    notes: body.notes ?? null,
    created_by: userId,
    created_at: timestamp,
    updated_at: timestamp,
  });
}

export const transactionHandlers: RequestHandler[] = [
  http.get(wsUrl('/transactions'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const q = new URL(request.url).searchParams;
    const all = inWorkspace(db.transactions, auth.ws)
      .map((t) => ({ ...t, is_settled: effectiveSettled(auth.ws, t) }))
      .filter((t) => matches(t, q, auth.ws))
      .sort(byNewest);
    const limit = Math.min(Number(q.get('limit') ?? 100), 500);
    const offset = Number(atob(q.get('cursor') ?? btoa('0')));
    const items = all.slice(offset, offset + limit);
    const accounts = [...new Set(all.map((t) => t.account_id))];
    const body: TransactionList = {
      items,
      next_cursor: offset + limit < all.length ? btoa(String(offset + limit)) : null,
      totals: {
        ...totalsOf(all),
        by_account: accounts.map((account_id) => ({
          account_id,
          ...totalsOf(all.filter((t) => t.account_id === account_id)),
        })),
      },
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/transactions'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createTransactionSchema);
    if ('error' in body) return body.error;
    const result = create(body.data, auth.ws, auth.user.id);
    if (result instanceof Response) return result;
    const row: Scoped<Transaction> = { ...result, workspace_id: auth.ws };
    db.transactions.push(row);
    return created(result, `/v1/workspaces/${auth.ws}/transactions/${result.id}`);
  }),

  /**
   * Marcar como pago/recebido (BE-075) e desfazer (BE-076), só fora do cartão: no cartão quem se
   * paga é a fatura (`422 settle_statement_instead`). Ciclo fechado: `409 CYCLE_CLOSED`.
   */
  http.post(wsUrl('/transactions/:id/settle'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const tx = db.transactions.find((t) => t.workspace_id === auth.ws && t.id === params.id);
    if (!tx) return notFound();
    const settleError = settleGuard(auth.ws, tx);
    if (settleError) return settleError;
    const text = await request.text();
    const body = (text ? JSON.parse(text) : {}) as { settled_at?: string };
    // Já quitado pela conta da pessoa: nada a fazer (BE-168).
    if (tx.settled_at === null && !settledByPerson(auth.ws, tx)) {
      tx.settled_at = body.settled_at ?? now();
      tx.is_settled = true;
    }
    return HttpResponse.json({ ...unscoped(tx), is_settled: true });
  }),

  http.delete(wsUrl('/transactions/:id/settle'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const tx = db.transactions.find((t) => t.workspace_id === auth.ws && t.id === params.id);
    if (!tx) return notFound();
    const settleError = settleGuard(auth.ws, tx);
    if (settleError) return settleError;
    if (tx.paid_by_person_id) return businessRule('paid_by_always_settled');
    if (settledByPerson(auth.ws, tx)) return businessRule('settled_with_person');
    tx.settled_at = null;
    tx.is_settled = false;
    return HttpResponse.json(unscoped(tx));
  }),

  /** Detalhe (BE-072): parcela traz o resumo do parcelamento. */
  http.get(wsUrl('/transactions/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const item = inWorkspace(db.transactions, auth.ws).find((t) => t.id === params.id);
    if (!item) return notFound();
    const plan = item.installment_plan_id
      ? inWorkspace(db.plans, auth.ws).find((p) => p.id === item.installment_plan_id)
      : undefined;
    return HttpResponse.json({
      ...item,
      is_settled: effectiveSettled(auth.ws, item),
      ...(plan
        ? {
            installment_plan: {
              id: plan.id,
              description: plan.description,
              installments_count: plan.installments_count,
              installment_amount_cents: plan.installment_amount_cents,
            },
          }
        : {}),
    });
  }),

  /**
   * Correção (BE-073), simplificada: parcela só aceita `occurred_on` e `notes`; ciclo de origem
   * e de destino precisam aceitar escrita; regra recalcula as partes pelo `ratio`.
   */
  http.patch(wsUrl('/transactions/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const tx = db.transactions.find((t) => t.workspace_id === auth.ws && t.id === params.id);
    if (!tx) return notFound();
    const body = (await request.json()) as UpdateTransactionBody;
    const account = db.accounts.find((a) => a.id === tx.account_id);
    const editable = ['occurred_on', 'notes'];
    // Fora do cartão, a parcela tem vencimento próprio (BE-158).
    if (account?.kind !== 'credit_card') editable.push('due_date', 'custom_dates');
    if (tx.installment_plan_id && Object.keys(body).some((k) => !editable.includes(k))) {
      return businessRule('managed_by_installment_plan');
    }
    const closed = (id: string) => db.cycles.find((c) => c.id === id)?.status === 'closed';
    if (closed(tx.cycle_id) || (body.cycle_id && closed(body.cycle_id))) {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    const {
      shares: bodyShares,
      settled,
      custom_dates: customDates,
      custom_amount: customAmount,
      ...rest
    } = body;
    let shareInput = bodyShares;
    // Valor só neste ciclo (BE-173): `false` volta ao valor e à divisão do cadastro.
    const template = db.recurring.find((r) => r.id === tx.recurring_template_id);
    let adjusted = tx.custom_amount;
    if (template && customAmount === false) {
      rest.amount_cents = template.amount_cents;
      rest.split_rule_id = template.split_rule_id;
      shareInput = template.split_rule_id
        ? undefined
        : generatedShares(auth.ws, template, template.amount_cents).map((s) => ({
            person_id: s.person_id,
            amount_cents: s.amount_cents,
          }));
      adjusted = false;
    } else if (
      template &&
      ((rest.amount_cents !== undefined && rest.amount_cents !== tx.amount_cents) ||
        rest.split_rule_id !== undefined ||
        bodyShares !== undefined)
    ) {
      adjusted = true;
    }
    if (tx.installment_plan_id || tx.recurring_template_id) {
      if (customDates === false) {
        const day = tx.recurring_template_id
          ? db.recurring.find((r) => r.id === tx.recurring_template_id)?.day_of_month
          : account?.due_day;
        const cycle = db.cycles.find((c) => c.id === tx.cycle_id)!;
        rest.due_date = day ? dayInCycle(cycle, day) : null;
        tx.custom_dates = false;
      } else if (rest.due_date !== undefined && rest.due_date !== tx.due_date) {
        tx.custom_dates = true;
      }
    }
    if (rest.paid_by_person_id !== undefined) {
      rest.paid_by_person_id = payerId(rest.paid_by_person_id, auth.ws);
    }
    const next = { ...tx, ...rest };
    const onCard = db.accounts.find((a) => a.id === next.account_id)?.kind === 'credit_card';
    const moved = next.type !== tx.type || next.account_id !== tx.account_id;
    if (moved && next.type === 'income' && onCard) {
      return businessRule('income_on_credit_card', { field: 'account_id' });
    }
    if (next.paid_by_person_id) {
      const parts = sharesOf(
        {
          ...next,
          split_rule_id: next.split_rule_id ?? undefined,
          shares: shareInput ?? (next.split_rule_id ? undefined : next.shares),
        },
        auth.ws,
      );
      if (parts instanceof Response) return parts;
      const refused = paidByGuard(
        { ...next, payer: next.paid_by_person_id, shares: parts, settled },
        auth.ws,
      );
      if (refused) return refused;
      tx.settled_at ??= now();
      tx.is_settled = true;
    }
    Object.assign(tx, rest);
    if (settled !== undefined) {
      tx.settled_at = settled ? now() : null;
      tx.is_settled = settled;
    }
    if (
      body.split_rule_id !== undefined ||
      shareInput !== undefined ||
      body.amount_cents !== undefined
    ) {
      const shares = sharesOf(
        {
          ...tx,
          split_rule_id: tx.split_rule_id ?? undefined,
          shares: shareInput ?? (tx.split_rule_id ? undefined : tx.shares),
        },
        auth.ws,
      );
      if (shares instanceof Response) return shares;
      tx.shares = shares;
      tx.my_amount_cents = tx.amount_cents - shares.reduce((sum, s) => sum + s.amount_cents, 0);
    }
    tx.custom_amount = adjusted;
    tx.updated_at = now();
    return HttpResponse.json(unscoped(tx));
  }),

  /** Exclusão suave (BE-074). Parcela: `422 managed_by_installment_plan`. */
  http.delete(wsUrl('/transactions/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const index = db.transactions.findIndex(
      (t) => t.workspace_id === auth.ws && t.id === params.id,
    );
    const tx = db.transactions[index];
    if (!tx) return notFound();
    if (tx.installment_plan_id) return businessRule('managed_by_installment_plan');
    if (db.cycles.find((c) => c.id === tx.cycle_id)?.status === 'closed') {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    db.transactions.splice(index, 1);
    db.deletedTransactions.push(tx);
    return new HttpResponse(null, { status: 204 });
  }),

  /** "Desfazer" a exclusão (BE-077): o mesmo registro volta, como era. */
  http.post(wsUrl('/transactions/:id/restore'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const alive = db.transactions.find((t) => t.workspace_id === auth.ws && t.id === params.id);
    if (alive) return HttpResponse.json(unscoped(alive));
    const index = db.deletedTransactions.findIndex(
      (t) => t.workspace_id === auth.ws && t.id === params.id,
    );
    const tx = db.deletedTransactions[index];
    if (!tx) return notFound();
    db.deletedTransactions.splice(index, 1);
    db.transactions.push(tx);
    return HttpResponse.json(unscoped(tx));
  }),
];
