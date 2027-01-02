import { http, HttpResponse, type RequestHandler } from 'msw';
import type { Cycle } from '@/features/cycles/types';
import {
  createRecurringSchema,
  updateRecurringSchema,
  type CreateRecurringBody,
} from '@/features/recurring/schemas';
import type {
  RecurringTemplate,
  RecurringTemplateList,
  RenewalList,
} from '@/features/recurring/types';
import { addDays, addMonths, dayInCycle, todayIn } from '@/lib/dates';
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

/** As renovações de `from` a `to` (BE-222), contadas da âncora. */
function renewals(r: RecurringTemplate, from: string, to: string): string[] {
  const { anchor_on: anchor, interval_count: count } = r;
  if (!anchor) return [];
  const at = (n: number) =>
    r.interval_unit === 'day' || r.interval_unit === 'week'
      ? addDays(anchor, n * count * (r.interval_unit === 'week' ? 7 : 1))
      : addMonths(anchor, n * count * (r.interval_unit === 'year' ? 12 : 1));
  const dates: string[] = [];
  for (let n = 0; at(n) <= to; n++) {
    if (r.ends_on_month && at(n).slice(0, 7) > r.ends_on_month.slice(0, 7)) break;
    if (at(n) >= from) dates.push(at(n));
  }
  return dates;
}

function nextOn(r: RecurringTemplate): string | null {
  if (!r.anchor_on || r.archived_at !== null) return null;
  const today = todayIn('America/Sao_Paulo');
  const from = r.anchor_on > today ? r.anchor_on : today;
  const limit = addDays(
    from,
    r.interval_count * { day: 1, week: 7, month: 31, year: 366 }[r.interval_unit],
  );
  return renewals(r, from, limit)[0] ?? null;
}

/** O que o intervalo decide (BE-222), ou o erro. */
function schedule(
  r: Pick<
    RecurringTemplate,
    'interval_unit' | 'interval_count' | 'anchor_on' | 'day_of_month' | 'ends_on_month'
  > & { starts_on_month?: string | undefined },
) {
  const invalid = (field: string) =>
    errorResponse(400, 'VALIDATION_ERROR', [{ field, issue: 'invalid' }]);
  const monthly = r.interval_unit === 'month' && r.interval_count === 1;
  if (!monthly && !r.anchor_on) return invalid('anchor_on');
  const starts = monthly ? r.starts_on_month : `${r.anchor_on!.slice(0, 7)}-01`;
  if (!starts) return invalid('starts_on_month');
  if (r.ends_on_month && r.ends_on_month < starts) return invalid('ends_on_month');
  return {
    interval_unit: r.interval_unit,
    interval_count: r.interval_count,
    anchor_on: monthly ? null : r.anchor_on,
    day_of_month: monthly ? r.day_of_month : null,
    starts_on_month: starts,
  };
}

const isActive = (r: RecurringTemplate, month: string) =>
  r.archived_at === null &&
  r.starts_on_month <= month &&
  (r.ends_on_month === null || month <= r.ends_on_month);

/** O modelo como a API devolve: sem `workspace_id` e com `is_active_now` calculado. */
const view = (row: Scoped<RecurringTemplate>): RecurringTemplate => {
  const template = unscoped<RecurringTemplate>(row);
  const next = nextOn(template);
  return {
    ...template,
    next_on: next,
    is_active_now: template.anchor_on
      ? next !== null
      : isActive(template, currentMonth(row.workspace_id)),
  };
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
function transactionFields(
  ws: string,
  template: RecurringTemplate,
  cycle: Cycle,
  on: string | null = null,
) {
  const isCard = inWorkspace(db.accounts, ws).some(
    (a) => a.id === template.account_id && a.kind === 'credit_card',
  );
  const day =
    on ?? (template.day_of_month === null ? null : dayInCycle(cycle, template.day_of_month));
  const dueDate = isCard ? null : day;
  const shares = generatedShares(ws, template, template.amount_cents);
  return {
    type: template.type,
    description: template.description,
    amount_cents: template.amount_cents,
    account_id: template.account_id,
    category_id: template.category_id,
    counterparty_person_id: template.counterparty_person_id,
    split_rule_id: template.split_rule_id,
    occurred_on: on ?? dueDate ?? cycle.start_date,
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
    if (template.anchor_on) {
      for (const on of renewals(template, cycle.start_date, cycle.end_date)) {
        add(cycle, on);
      }
      continue;
    }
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
    add(cycle, null);
  }
  return count;

  /** Sem a conta do cartão (a fatura que cobra a data): aqui vale o ciclo que a contém. */
  function add(cycle: Cycle, on: string | null) {
    const timestamp = now();
    db.transactions.push({
      ...makeTransaction({
        ...transactionFields(ws, template, cycle, on),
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
}

/** Média por mês do que não é mensal (BE-222). */
const average = (all: RecurringTemplate[], type: string) =>
  Math.round(
    all
      .filter((r) => r.is_active_now && r.anchor_on && r.type === type)
      .reduce((sum, r) => {
        const months = { day: 12 / 365.25, week: 84 / 365.25, month: 1, year: 12 }[r.interval_unit];
        return sum + r.amount_cents / (months * r.interval_count);
      }, 0),
  );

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
    const active = all.filter((r) => r.is_active_now && !r.anchor_on);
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
        non_monthly_income_cents: average(all, 'income'),
        non_monthly_expense_cents: average(all, 'expense'),
      },
    };
    return HttpResponse.json(body);
  }),

  /** As renovações próximas (BE-223). A antecedência é um quarto do intervalo, no máximo 30 dias (D-062). */
  http.get(wsUrl('/recurring-templates/renewals'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const today = todayIn(auth.user.timezone);
    const items = inWorkspace(db.recurring, auth.ws).flatMap((r): RenewalList['items'] => {
      if (r.type !== 'expense' || !r.anchor_on || r.archived_at !== null) return [];
      const unitDays = { day: 1, week: 7, month: 365.25 / 12, year: 365.25 }[r.interval_unit];
      const notice = Math.min(30, Math.floor((unitDays * r.interval_count) / 4));
      if (notice === 0) return [];
      const launched = db.transactions.filter((tx) => tx.recurring_template_id === r.id);
      const on = renewals(r, today, addDays(today, notice)).find(
        (date) => !launched.some((tx) => tx.occurred_on === date && tx.is_settled),
      );
      if (!on) return [];
      const tx = launched.find((item) => item.occurred_on === on);
      return [
        {
          template_id: r.id,
          description: r.description,
          amount_cents: tx?.amount_cents ?? r.amount_cents,
          account_id: r.account_id,
          interval_unit: r.interval_unit,
          interval_count: r.interval_count,
          renews_on: on,
          notice_days: notice,
          cycle_id: tx?.cycle_id ?? null,
          transaction_id: tx?.id ?? null,
        },
      ];
    });
    return HttpResponse.json({
      today,
      items: items.sort((a, b) => a.renews_on.localeCompare(b.renews_on)),
    } satisfies RenewalList);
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
    const dates = schedule({
      interval_unit: fields.interval_unit ?? 'month',
      interval_count: fields.interval_count ?? 1,
      anchor_on: fields.anchor_on ?? null,
      day_of_month: fields.day_of_month ?? null,
      starts_on_month: fields.starts_on_month,
      ends_on_month: fields.ends_on_month ?? null,
    });
    if (dates instanceof Response) return dates;
    const row: Scoped<RecurringTemplate> = {
      id: fields.id ?? crypto.randomUUID(),
      type: fields.type,
      description: fields.description,
      amount_cents: fields.amount_cents,
      account_id: fields.account_id ?? null,
      category_id: fields.category_id ?? null,
      counterparty_person_id: fields.counterparty_person_id ?? null,
      ...split,
      ...dates,
      next_on: null,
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
    const dates = schedule({ ...row, ...changes });
    if (dates instanceof Response) return dates;
    const next = { ...row, ...changes, ...dates };
    const moved = (['interval_unit', 'interval_count', 'anchor_on'] as const).some(
      (key) => next[key] !== row[key],
    );
    const refused = incomeSplit(next) ?? incomeOnCard(auth.ws, next);
    if (refused) return refused;
    Object.assign(row, changes, dates, archived === false ? { archived_at: null } : {});

    // Com `apply_to_pending`, reescreve os lançamentos pendentes de ciclos não fechados (BE-092).
    let updated = 0;
    let generated_transactions = 0;
    let removed_transactions = 0;
    if (apply_to_pending && moved) {
      // Datas novas (BE-222): refaz as pendentes de hoje em diante.
      const open = new Set(db.cycles.filter((c) => c.status !== 'closed').map((c) => c.id));
      const today = todayIn('America/Sao_Paulo');
      const kept = db.transactions.filter(
        (tx) =>
          tx.recurring_template_id !== row.id ||
          tx.is_settled ||
          !open.has(tx.cycle_id) ||
          (tx.due_date ?? tx.occurred_on) < today,
      );
      removed_transactions = db.transactions.length - kept.length;
      db.transactions = kept;
      generated_transactions = applyToOpenCycles(auth.ws, view(row), auth.user.id);
    } else if (apply_to_pending) {
      for (const tx of db.transactions) {
        if (tx.recurring_template_id !== row.id || tx.is_settled) continue;
        const cycle = db.cycles.find((c) => c.id === tx.cycle_id);
        if (!cycle || cycle.status === 'closed') continue;
        const on = row.anchor_on ? tx.occurred_on : null;
        const generated = transactionFields(auth.ws, view(row), cycle, on);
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
    return HttpResponse.json({
      template: view(row),
      updated_transactions: updated,
      generated_transactions,
      removed_transactions,
    });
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
