import { http, HttpResponse, type RequestHandler } from 'msw';
import type { Cycle } from '@/features/cycles/types';
import {
  createRecurringSchema,
  updateRecurringSchema,
  type CreateRecurringBody,
} from '@/features/recurring/schemas';
import type { RecurringTemplate, RecurringTemplateList } from '@/features/recurring/types';
import { dayInCycle } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { makeTransaction } from '../factories';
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
  generatedShares,
  templateSplit,
} from './shared';

/** Mês de referência do "agora" (BE-090): o do ciclo `open`, ou o mês corrente. */
function currentMonth(ws: string): string {
  const open = inWorkspace(db.cycles, ws).find((c) => c.status === 'open');
  return open?.reference_month ?? `${new Date().toISOString().slice(0, 7)}-01`;
}

const isActive = (r: RecurringTemplate, month: string) =>
  r.archived_at === null &&
  r.starts_on_month <= month &&
  (r.ends_on_month === null || month <= r.ends_on_month);

/** O modelo como a API devolve: sem `workspace_id` e com `is_active_now` calculado. */
const view = (row: Scoped<RecurringTemplate>): RecurringTemplate => {
  const template = unscoped<RecurringTemplate>(row);
  return { ...template, is_active_now: isActive(template, currentMonth(row.workspace_id)) };
};

/** Receitas primeiro, depois pelo dia (sem dia no fim) e pela descrição (BE-090). */
function order(a: RecurringTemplate, b: RecurringTemplate): number {
  return (
    Number(a.type !== 'income') - Number(b.type !== 'income') ||
    (a.day_of_month ?? 99) - (b.day_of_month ?? 99) ||
    a.description.localeCompare(b.description, 'pt-BR')
  );
}

/** Campos do lançamento que vêm do modelo (BE-094). */
function transactionFields(ws: string, template: RecurringTemplate, cycle: Cycle) {
  const isCard = inWorkspace(db.accounts, ws).some(
    (a) => a.id === template.account_id && a.kind === 'credit_card',
  );
  const dueDate =
    template.day_of_month !== null && !isCard ? dayInCycle(cycle, template.day_of_month) : null;
  const shares = generatedShares(ws, template, template.amount_cents);
  return {
    type: template.type,
    description: template.description,
    amount_cents: template.amount_cents,
    account_id: template.account_id,
    category_id: template.category_id,
    counterparty_person_id: template.counterparty_person_id,
    split_rule_id: template.split_rule_id,
    occurred_on: dueDate ?? cycle.start_date,
    due_date: dueDate,
    shares,
    my_amount_cents: template.amount_cents - shares.reduce((sum, s) => sum + s.amount_cents, 0),
  };
}

/**
 * Aplica o modelo nos ciclos `open` e `planned` cujo mês está no intervalo (BE-094): um lançamento
 * pendente por ciclo, se ainda não houver. Devolve quantos criou.
 */
function applyToOpenCycles(ws: string, template: RecurringTemplate, userId: string): number {
  let count = 0;
  for (const cycle of inWorkspace(db.cycles, ws)) {
    if (cycle.status !== 'open' && cycle.status !== 'planned') continue;
    const month = cycle.reference_month;
    if (month < template.starts_on_month) continue;
    if (template.ends_on_month !== null && month > template.ends_on_month) continue;
    if (
      db.transactions.some(
        (t) => t.recurring_template_id === template.id && t.cycle_id === cycle.id,
      )
    ) {
      continue;
    }
    const timestamp = now();
    db.transactions.push({
      ...makeTransaction({
        ...transactionFields(ws, template, cycle),
        cycle_id: cycle.id,
        recurring_template_id: template.id,
        settled_at: null,
        is_settled: false,
        notes: null,
        created_by: userId,
        created_at: timestamp,
        updated_at: timestamp,
      }),
      workspace_id: ws,
    });
    count += 1;
  }
  return count;
}

/** Receita não se divide (`422 income_cannot_be_split`, BE-091). */
const incomeSplit = (t: { type?: string; split_rule_id?: string | null; shares?: unknown[] }) =>
  t.type === 'income' && (t.split_rule_id || t.shares?.length)
    ? businessRule('income_cannot_be_split', { field: 'split_rule_id' })
    : null;

/** Receita não fica em cartão (`422 income_on_credit_card`, BE-159). */
const incomeOnCard = (ws: string, t: { type?: string; account_id?: string | null }) =>
  t.type === 'income' &&
  inWorkspace(db.accounts, ws).some((a) => a.id === t.account_id && a.kind === 'credit_card')
    ? businessRule('income_on_credit_card', { field: 'account_id' })
    : null;

/** Modelos recorrentes (BE-090 a BE-094). */
export const recurringHandlers: RequestHandler[] = [
  http.get(wsUrl('/recurring-templates'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const type = url.searchParams.get('type');
    const all = db.recurring.filter((r) => r.workspace_id === auth.ws).map(view);
    const active = all.filter((r) => r.is_active_now);
    const body: RecurringTemplateList = {
      items: all
        .filter((r) => url.searchParams.get('include_archived') === 'true' || !r.archived_at)
        .filter((r) => !type || r.type === type)
        .sort(order),
      totals: {
        income_cents: active
          .filter((r) => r.type === 'income')
          .reduce((sum, r) => sum + r.amount_cents, 0),
        expense_cents: active
          .filter((r) => r.type === 'expense')
          .reduce((sum, r) => sum + r.amount_cents, 0),
      },
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/recurring-templates'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createRecurringSchema);
    if ('error' in parsed) return parsed.error;
    const body: CreateRecurringBody = parsed.data;
    if (body.id && db.recurring.some((r) => r.id === body.id)) {
      return errorResponse(409, 'DUPLICATE_ID');
    }
    const refused = incomeSplit(body) ?? incomeOnCard(auth.ws, body);
    if (refused) return refused;
    const { apply_to_open_cycles = true, ...fields } = body;
    const split = templateSplit(auth.ws, fields, fields.amount_cents);
    if (split instanceof Response) return split;
    const row: Scoped<RecurringTemplate> = {
      id: fields.id ?? crypto.randomUUID(),
      type: fields.type,
      description: fields.description,
      amount_cents: fields.amount_cents,
      account_id: fields.account_id ?? null,
      category_id: fields.category_id ?? null,
      counterparty_person_id: fields.counterparty_person_id ?? null,
      ...split,
      day_of_month: fields.day_of_month ?? null,
      starts_on_month: fields.starts_on_month,
      ends_on_month: fields.ends_on_month ?? null,
      archived_at: null,
      is_active_now: false,
      workspace_id: auth.ws,
    };
    db.recurring.push(row);
    const generated = apply_to_open_cycles
      ? applyToOpenCycles(auth.ws, view(row), auth.user.id)
      : 0;
    return created(
      { template: view(row), generated_transactions: generated },
      `/v1/workspaces/${auth.ws}/recurring-templates/${row.id}`,
    );
  }),

  http.patch(wsUrl('/recurring-templates/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.recurring.find((r) => r.workspace_id === auth.ws && r.id === params.id);
    if (!row) return notFound();
    const parsed = await parseBody(request, updateRecurringSchema);
    if ('error' in parsed) return parsed.error;
    const {
      archived,
      apply_to_pending = false,
      split_rule_id: ruleInput,
      shares: sharesInput,
      ...fields
    } = parsed.data;
    const split = templateSplit(
      auth.ws,
      { split_rule_id: ruleInput, shares: sharesInput },
      fields.amount_cents ?? row.amount_cents,
      row,
    );
    if (split instanceof Response) return split;
    const changes = { ...fields, ...split };
    const next = { ...row, ...changes };
    if (next.ends_on_month && next.ends_on_month < next.starts_on_month) {
      return errorResponse(400, 'VALIDATION_ERROR', [
        { field: 'ends_on_month', issue: 'must not be before starts_on_month' },
      ]);
    }
    const refused = incomeSplit(next) ?? incomeOnCard(auth.ws, next);
    if (refused) return refused;
    Object.assign(row, changes, archived === false ? { archived_at: null } : {});

    // Com `apply_to_pending`, reescreve os lançamentos pendentes de ciclos não fechados (BE-092).
    let updated = 0;
    if (apply_to_pending) {
      for (const tx of db.transactions) {
        if (tx.recurring_template_id !== row.id || tx.is_settled) continue;
        const cycle = db.cycles.find((c) => c.id === tx.cycle_id);
        if (!cycle || cycle.status === 'closed') continue;
        const generated = transactionFields(auth.ws, view(row), cycle);
        // O valor ajustado no ciclo fica (D-022).
        const kept = tx.custom_amount
          ? {
              amount_cents: tx.amount_cents,
              split_rule_id: tx.split_rule_id,
              shares: tx.shares,
              my_amount_cents: tx.my_amount_cents,
            }
          : {};
        Object.assign(tx, generated, kept, { updated_at: now() });
        updated += 1;
      }
    }
    return HttpResponse.json({ template: view(row), updated_transactions: updated });
  }),

  http.delete(wsUrl('/recurring-templates/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.recurring.find((r) => r.workspace_id === auth.ws && r.id === params.id);
    if (!row) return notFound();
    row.archived_at ??= now();
    return noContent();
  }),
];
