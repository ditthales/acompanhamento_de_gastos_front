import { http, HttpResponse, type RequestHandler } from 'msw';
import type { CreateTransactionBody } from '@/features/transactions/schemas';
import { createTransactionSchema } from '@/features/transactions/schemas';
import type {
  Transaction,
  TransactionList,
  TransactionShare,
  TransactionTotals,
} from '@/features/transactions/types';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { makeTransaction } from '../factories';
import { effectiveSettled } from './cycle-views';
import {
  access,
  businessRule,
  created,
  errorResponse,
  notFound,
  now,
  parseBody,
  wsUrl,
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

/** `occurred_on DESC, created_at DESC, id DESC`, como o backend. */
function byNewest(a: Transaction, b: Transaction): number {
  return (
    b.occurred_on.localeCompare(a.occurred_on) ||
    b.created_at.localeCompare(a.created_at) ||
    b.id.localeCompare(a.id)
  );
}

function totalsOf(items: Transaction[]): TransactionTotals {
  return {
    count: items.length,
    amount_cents: items.reduce((sum, t) => sum + t.amount_cents, 0),
    my_amount_cents: items.reduce((sum, t) => sum + t.my_amount_cents, 0),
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
  if (person && !t.shares.some((s) => s.person_id === person)) return false;
  const installments = q.get('installments');
  if (installments === 'only' && !t.installment_plan_id) return false;
  if (installments === 'exclude' && t.installment_plan_id) return false;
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

/** Partes das outras pessoas: manuais, ou pelo `ratio` da regra de divisão. */
function sharesOf(body: CreateTransactionBody, ws: string): TransactionShare[] | Response {
  const people = inWorkspace(db.people, ws);
  if (body.split_rule_id) {
    const rule = inWorkspace(db.splitRules, ws).find((r) => r.id === body.split_rule_id);
    if (!rule)
      return errorResponse(422, 'INVALID_REFERENCE', [
        { field: 'split_rule_id', issue: 'not_found' },
      ]);
    return rule.participants
      .filter((p) => !p.is_self)
      .map((p) => ({
        person_id: p.person_id,
        person_name: p.person_name,
        amount_cents: Math.round(body.amount_cents * p.ratio),
      }));
  }
  const shares: TransactionShare[] = [];
  for (const share of body.shares ?? []) {
    const person = people.find((p) => p.id === share.person_id);
    if (!person)
      return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'shares', issue: 'not_found' }]);
    if (person.archived_at) return businessRule('person_archived');
    if (person.is_self) return businessRule('self_in_shares');
    if (Math.sign(share.amount_cents) !== Math.sign(body.amount_cents))
      return businessRule('share_sign');
    shares.push({ ...share, person_name: person.name });
  }
  const sum = shares.reduce((acc, s) => acc + s.amount_cents, 0);
  if (Math.abs(sum) > Math.abs(body.amount_cents)) return businessRule('shares_exceed_amount');
  return shares;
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

  // Pagamento (BE-071): cartão nunca; sem vencimento e sem `settled`, nasce pago.
  const isCard = account?.kind === 'credit_card';
  if (isCard && body.settled) return businessRule('settle_statement_instead');
  const settled = isCard ? false : (body.settled ?? !body.due_date);

  const shares = sharesOf(body, ws);
  if (shares instanceof Response) return shares;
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
    if (tx.settled_at === null) {
      tx.settled_at = body.settled_at ?? now();
      tx.is_settled = true;
    }
    return HttpResponse.json(unscoped(tx));
  }),

  http.delete(wsUrl('/transactions/:id/settle'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const tx = db.transactions.find((t) => t.workspace_id === auth.ws && t.id === params.id);
    if (!tx) return notFound();
    const settleError = settleGuard(auth.ws, tx);
    if (settleError) return settleError;
    tx.settled_at = null;
    tx.is_settled = false;
    return HttpResponse.json(unscoped(tx));
  }),

  http.get(wsUrl('/transactions/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const item = inWorkspace(db.transactions, auth.ws).find((t) => t.id === params.id);
    return item ? HttpResponse.json(item) : notFound();
  }),
];
