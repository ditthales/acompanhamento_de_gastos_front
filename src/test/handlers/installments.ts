import { http, HttpResponse, type RequestHandler } from 'msw';
import type {
  InstallmentPlan,
  InstallmentPlanDetail,
  InstallmentPlanList,
  InstallmentProjection,
  InstallmentsByAccount,
  PlanInstallment,
  PlanState,
  PlanStatus,
} from '@/features/installments/types';
import { createPlanSchema, updatePlanSchema } from '@/features/installments/schemas';
import {
  amountOf,
  fromInstallment,
  resolveTotal,
  sumOf,
  type PlanAmounts,
} from '@/features/installments/lib/plan-math';
import type { Cycle } from '@/features/cycles/types';
import { addMonths, clampDay, monthsBetween, parseIsoDate, toIsoDate } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { makeTransaction } from '../factories';
import { personName } from '../person-balances';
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
  generatedShares,
  templateSplit,
} from './shared';

/** Mês de referência padrão (BE-080): o do ciclo `open`, ou o mês corrente. */
export function currentReferenceMonth(ws: string): string {
  const open = inWorkspace(db.cycles, ws).find((c) => c.status === 'open');
  return open?.reference_month ?? `${new Date().toISOString().slice(0, 7)}-01`;
}

/** Minha proporção no plano (BE-169): pela regra (0 se não participo), pelas partes manuais, ou 1. */
export function selfRatio(
  ws: string,
  plan: Pick<InstallmentPlan, 'split_rule_id' | 'shares' | 'installment_amount_cents'>,
): number {
  if (!plan.split_rule_id) {
    const others = plan.shares.reduce((sum, s) => sum + s.amount_cents, 0);
    return 1 - others / plan.installment_amount_cents;
  }
  const rule = inWorkspace(db.splitRules, ws).find((r) => r.id === plan.split_rule_id);
  return rule?.participants.find((p) => p.is_self)?.ratio ?? 0;
}

/** `planStatus` do backend: a situação do plano no mês de referência. */
export function planStatus(
  plan: Pick<
    InstallmentPlan,
    | 'installment_amount_cents'
    | 'first_installment_amount_cents'
    | 'installments_count'
    | 'first_reference_month'
    | 'cancelled_at'
  >,
  referenceMonth: string,
  myRatio: number,
): PlanStatus {
  const count = plan.installments_count;
  const current = monthsBetween(plan.first_reference_month, referenceMonth) + 1;
  let state: PlanState;
  let currentNumber: number | null = null;
  let remaining = 0;
  if (plan.cancelled_at) {
    state = 'cancelled';
  } else if (current < 1) {
    state = 'not_started';
    remaining = count;
  } else if (current > count) {
    state = 'finished';
  } else {
    state = 'active';
    currentNumber = current;
    remaining = count - current;
  }
  const outstanding =
    state === 'not_started' ? sumOf(plan, count) : remaining * plan.installment_amount_cents;
  return {
    reference_month: referenceMonth,
    state,
    current_number: currentNumber,
    remaining,
    outstanding_cents: outstanding,
    my_ratio: myRatio,
    my_installment_cents: Math.round(amountOf(plan, currentNumber) * myRatio),
    my_outstanding_cents: Math.round(outstanding * myRatio),
    responsibility: myRatio >= 1 ? 'mine' : myRatio <= 0 ? 'others' : 'shared',
  };
}

/** O plano como a API devolve: sem `workspace_id`, com o nome da conta e a situação no mês. */
export function planView(row: Scoped<InstallmentPlan>, month: string): InstallmentPlan {
  const plan = unscoped<InstallmentPlan>(row);
  const account = db.accounts.find((a) => a.id === plan.account_id);
  return {
    ...plan,
    account_name: account?.name ?? plan.account_name,
    counterparty_person_name: plan.counterparty_person_id
      ? personName(row.workspace_id, plan.counterparty_person_id)
      : null,
    status: planStatus(plan, month, selfRatio(row.workspace_id, plan)),
  };
}

type AmountsBody = {
  installment_amount_cents?: number | undefined;
  first_installment_amount_cents?: number | undefined;
  total_amount_cents?: number | null | undefined;
};
type StoredAmounts = Required<PlanAmounts> & { total_amount_cents: number | null };

const stored = (amounts: PlanAmounts, total: number | null): StoredAmounts => ({
  installment_amount_cents: amounts.installment_amount_cents,
  first_installment_amount_cents: amounts.first_installment_amount_cents ?? null,
  total_amount_cents: total,
});

/** Valores do `POST` (BE-130): pelo total ou pela parcela, com ou sem a primeira. */
function newAmounts(
  { installment_amount_cents, first_installment_amount_cents, total_amount_cents }: AmountsBody,
  count: number,
): StoredAmounts | { error: Response } {
  const first = first_installment_amount_cents ?? null;
  if (typeof total_amount_cents === 'number') {
    const resolved = resolveTotal(total_amount_cents, count, first);
    if (resolved.ok) return stored(resolved.amounts, total_amount_cents);
    return {
      error:
        resolved.issue === 'total_too_small'
          ? businessRule(resolved.issue, { field: 'total_amount_cents' })
          : businessRule(resolved.issue, {
              field: 'first_installment_amount_cents',
              suggestion: resolved.suggestion,
            }),
    };
  }
  if (installment_amount_cents === undefined) {
    return { error: businessRule('amount_required', { field: 'installment_amount_cents' }) };
  }
  const amounts = fromInstallment(installment_amount_cents, count, first);
  return stored(amounts, first === null ? null : sumOf(amounts, count));
}

/** Valores depois do `PATCH` (`resolvePatchAmounts` do backend). */
function patchedAmounts(
  row: InstallmentPlan,
  body: AmountsBody,
  count: number,
): StoredAmounts | { error: Response } {
  const { installment_amount_cents: installment, first_installment_amount_cents: first } = body;
  if (typeof body.total_amount_cents === 'number') return newAmounts(body, count);
  const total = body.total_amount_cents === null ? null : row.total_amount_cents;
  if (first !== undefined && installment === undefined && total !== null) {
    return newAmounts({ total_amount_cents: total, first_installment_amount_cents: first }, count);
  }
  const changed = installment !== undefined || first !== undefined;
  if (!changed && count === row.installments_count) return stored(row, total);
  const amounts = changed
    ? fromInstallment(installment ?? row.installment_amount_cents, count, first ?? null)
    : row;
  return stored(amounts, total === null && first === undefined ? null : sumOf(amounts, count));
}

/** Plano novo: a situação é calculada na resposta (`planView`); aqui fica um marcador. */
const planStatusless = (plan: Omit<InstallmentPlan, 'status'>): InstallmentPlan => ({
  ...plan,
  status: planStatus(plan, plan.first_reference_month, 1),
});

/** Quem termina primeiro, depois a descrição (BE-080). */
const byEnd = (a: InstallmentPlan, b: InstallmentPlan) =>
  a.last_reference_month.localeCompare(b.last_reference_month) ||
  a.description.localeCompare(b.description, 'pt-BR');

const STATES = ['active', 'not_started', 'finished', 'cancelled', 'all'];

/** `dayInCycle` do backend: o dia `day` dentro do período do ciclo. */
function dayInCycle(cycle: Cycle, day: number): string {
  const onDay = (iso: string) => {
    const { year, month } = parseIsoDate(iso);
    return toIsoDate({ year, month, day: clampDay(year, month, day) });
  };
  let candidate = onDay(cycle.start_date);
  if (candidate < cycle.start_date) candidate = onDay(addMonths(cycle.start_date, 1));
  return candidate > cycle.end_date ? cycle.end_date : candidate;
}

/** Vencimento da parcela: o dia do plano (BE-175) ou o da conta; no cartão, quem vence é a fatura. */
function dueDate(plan: InstallmentPlan, cycle: Cycle): string | null {
  const account = db.accounts.find((a) => a.id === plan.account_id);
  const day = account?.kind === 'credit_card' ? null : (plan.due_day ?? account?.due_day);
  return day ? dayInCycle(cycle, day) : null;
}

/** A pessoa do plano (BE-175, BE-177): existe, está ativa e não é "eu". Só a receita a exige. */
function personProblem(
  ws: string,
  type: InstallmentPlan['type'],
  id: string | null | undefined,
): Response | null {
  const field = 'counterparty_person_id';
  if (!id) return type === 'income' ? businessRule('person_required', { field }) : null;
  const person = inWorkspace(db.people, ws).find((p) => p.id === id);
  if (!person) return errorResponse(422, 'INVALID_REFERENCE', [{ field, issue: 'not_found' }]);
  if (person.is_self) return businessRule('self_person', { field });
  return person.archived_at ? businessRule('archived_reference', { field }) : null;
}

/** O que eu pago tem uma conta ativa, uma pessoa ou as duas, e nunca cartão com pessoa (BE-177). */
function accountProblem(
  ws: string,
  accountId: string | null | undefined,
  personId: string | null | undefined,
): Response | null {
  const field = 'account_id';
  if (!accountId) return personId ? null : businessRule('account_required', { field });
  const account = inWorkspace(db.accounts, ws).find((a) => a.id === accountId);
  if (!account) return errorResponse(422, 'INVALID_REFERENCE', [{ field, issue: 'not_found' }]);
  if (account.archived_at) return businessRule('account_archived', { field });
  return personId && account.kind === 'credit_card'
    ? businessRule('person_on_credit_card', { field: 'counterparty_person_id' })
    : null;
}

/**
 * Gera as parcelas nos ciclos que existem e aceitam escrita (BE-087): uma por ciclo cujo mês cai
 * no intervalo do plano, com as partes da regra. Devolve quantas criou.
 */
export function generateInstallments(ws: string, plan: InstallmentPlan, userId: string): number {
  let count = 0;
  for (const cycle of inWorkspace(db.cycles, ws)) {
    if (cycle.status === 'closed') continue;
    const n = monthsBetween(plan.first_reference_month, cycle.reference_month) + 1;
    if (n < 1 || n > plan.installments_count) continue;
    if (db.transactions.some((t) => t.installment_plan_id === plan.id && t.cycle_id === cycle.id)) {
      continue;
    }
    const amount = amountOf(plan, n);
    const shares = generatedShares(ws, plan, plan.installment_amount_cents, amount);
    const purchaseInCycle =
      plan.purchase_date !== null &&
      plan.purchase_date >= cycle.start_date &&
      plan.purchase_date <= cycle.end_date;
    const timestamp = now();
    db.transactions.push({
      ...makeTransaction({
        cycle_id: cycle.id,
        type: plan.type,
        counterparty_person_id: plan.counterparty_person_id,
        account_id: plan.account_id,
        category_id: plan.category_id,
        description: plan.description,
        amount_cents: amount,
        occurred_on: n === 1 && purchaseInCycle ? plan.purchase_date! : cycle.start_date,
        due_date: dueDate(plan, cycle),
        split_rule_id: plan.split_rule_id,
        shares,
        my_amount_cents: amount - shares.reduce((sum, x) => sum + x.amount_cents, 0),
        installment_plan_id: plan.id,
        installment_number: n,
        installments_count: plan.installments_count,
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

/** Parcelas do plano, da 1ª à última, com o estado de cada uma (BE-082). */
function planInstallments(ws: string, plan: InstallmentPlan): PlanInstallment[] {
  const cycles = inWorkspace(db.cycles, ws);
  const firstCycleMonth = cycles.map((c) => c.reference_month).sort()[0];
  return Array.from({ length: plan.installments_count }, (_, i) => {
    const number = i + 1;
    const month = addMonths(plan.first_reference_month, i);
    const tx = db.transactions.find(
      (t) => t.installment_plan_id === plan.id && t.installment_number === number,
    );
    if (tx) {
      return {
        number,
        reference_month: month,
        transaction_id: tx.id,
        cycle_id: tx.cycle_id,
        state: 'generated',
        is_settled: effectiveSettled(ws, tx),
      };
    }
    const hasCycle = cycles.some((c) => c.reference_month === month);
    const before = firstCycleMonth === undefined || month < firstCycleMonth;
    const future = !plan.cancelled_at && !hasCycle && !before;
    return {
      number,
      reference_month: month,
      transaction_id: null,
      cycle_id: null,
      state: future ? 'future' : 'not_generated',
    };
  });
}

const findPlan = (ws: string, id: unknown) =>
  db.plans.find((p) => p.workspace_id === ws && p.id === id);

/** Parcelas do plano em ciclos que aceitam escrita, com o ciclo de cada uma. */
function writableInstallments(ws: string, planId: string) {
  return db.transactions.flatMap((tx) => {
    if (tx.installment_plan_id !== planId) return [];
    const cycle = inWorkspace(db.cycles, ws).find((c) => c.id === tx.cycle_id);
    return cycle && cycle.status !== 'closed' ? [{ tx, cycle }] : [];
  });
}

/** Parcelamentos (BE-080 a BE-086). */
export const installmentHandlers: RequestHandler[] = [
  http.get(wsUrl('/installment-plans'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const state = url.searchParams.get('state') ?? 'active';
    if (!STATES.includes(state)) {
      return errorResponse(400, 'VALIDATION_ERROR', [{ field: 'state', issue: 'invalid' }]);
    }
    const monthParam = url.searchParams.get('month');
    const month = monthParam ? `${monthParam.slice(0, 7)}-01` : currentReferenceMonth(auth.ws);
    const accountId = url.searchParams.get('account_id');
    const type = url.searchParams.get('type') ?? 'expense';
    const plans = db.plans
      .filter(
        (p) =>
          p.workspace_id === auth.ws &&
          p.type === type &&
          (!accountId || p.account_id === accountId),
      )
      .map((p) => planView(p, month))
      .sort(byEnd);

    // `totals` soma sempre os planos em andamento no mês, qualquer que seja o filtro `state`.
    const totals: InstallmentPlanList['totals'] = {
      monthly_cents: 0,
      my_monthly_cents: 0,
      outstanding_cents: 0,
      my_outstanding_cents: 0,
      by_responsibility: {
        mine: { monthly_cents: 0, outstanding_cents: 0 },
        shared: { monthly_cents: 0, my_monthly_cents: 0, outstanding_cents: 0 },
        others: { monthly_cents: 0, outstanding_cents: 0 },
      },
    };
    for (const plan of plans) {
      const { status } = plan;
      if (status.state !== 'active') continue;
      const amount = amountOf(plan, status.current_number);
      totals.monthly_cents += amount;
      totals.my_monthly_cents += status.my_installment_cents;
      totals.outstanding_cents += status.outstanding_cents;
      totals.my_outstanding_cents += status.my_outstanding_cents;
      const group = totals.by_responsibility[status.responsibility];
      group.monthly_cents += amount;
      group.outstanding_cents += status.outstanding_cents;
      if (status.responsibility === 'shared') {
        totals.by_responsibility.shared.my_monthly_cents += status.my_installment_cents;
      }
    }

    const body: InstallmentPlanList = {
      reference_month: month,
      items: state === 'all' ? plans : plans.filter((p) => p.status.state === state),
      totals,
    };
    return HttpResponse.json(body);
  }),

  http.get(wsUrl('/installments/by-account'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const maxParam = url.searchParams.get('max_remaining');
    const max = maxParam === null ? undefined : Number(maxParam);
    if (max !== undefined && (!Number.isInteger(max) || max < 0)) {
      return errorResponse(400, 'VALIDATION_ERROR', [{ field: 'max_remaining', issue: 'invalid' }]);
    }
    const monthParam = url.searchParams.get('month');
    const month = monthParam ? `${monthParam.slice(0, 7)}-01` : currentReferenceMonth(auth.ws);
    const groups = new Map<string, InstallmentsByAccount['items'][number]>();
    for (const row of db.plans) {
      if (row.workspace_id !== auth.ws || row.type !== 'expense') continue;
      const plan = planView(row, month);
      if (plan.status.state !== 'active') continue;
      if (max !== undefined && plan.status.remaining > max) continue;
      // O credor é a pessoa para quem vai o dinheiro (BE-177) ou a conta.
      const personId = plan.counterparty_person_id;
      const account = personId ? undefined : db.accounts.find((a) => a.id === plan.account_id);
      const key = personId ?? plan.account_id ?? '';
      const group = groups.get(key) ?? {
        account_id: account?.id ?? null,
        account_name: account?.name ?? null,
        kind: account?.kind ?? null,
        person_id: personId,
        person_name: personId ? plan.counterparty_person_name : null,
        plans_count: 0,
        outstanding_cents: 0,
        monthly_cents: 0,
        my_outstanding_cents: 0,
      };
      group.plans_count += 1;
      group.outstanding_cents += plan.status.outstanding_cents;
      group.monthly_cents += amountOf(plan, plan.status.current_number);
      group.my_outstanding_cents += plan.status.outstanding_cents * plan.status.my_ratio;
      groups.set(key, group);
    }
    const items = [...groups.values()]
      .map((g) => ({ ...g, my_outstanding_cents: Math.round(g.my_outstanding_cents) }))
      .sort(
        (a, b) =>
          b.outstanding_cents - a.outstanding_cents ||
          (a.person_name ?? a.account_name ?? '').localeCompare(
            b.person_name ?? b.account_name ?? '',
            'pt-BR',
          ),
      );
    const body: InstallmentsByAccount = { reference_month: month, items };
    return HttpResponse.json(body);
  }),

  http.get(wsUrl('/installments/projection'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const months = Number(url.searchParams.get('months') ?? 24);
    if (!Number.isInteger(months) || months < 1 || months > 120) {
      return errorResponse(400, 'VALIDATION_ERROR', [{ field: 'months', issue: 'invalid' }]);
    }
    const fromParam = url.searchParams.get('from');
    const from = fromParam ? `${fromParam.slice(0, 7)}-01` : currentReferenceMonth(auth.ws);
    const plans = db.plans
      .filter((p) => p.workspace_id === auth.ws && p.type === 'expense' && !p.cancelled_at)
      .map((p) => ({
        plan: p,
        first: p.first_reference_month,
        last: addMonths(p.first_reference_month, p.installments_count - 1),
        ratio: selfRatio(auth.ws, p),
      }));
    const body: InstallmentProjection = {
      from,
      items: Array.from({ length: months }, (_, i) => {
        const month = addMonths(from, i);
        const paying = plans.filter((p) => p.first <= month && month <= p.last);
        const ending = plans.filter((p) => p.last === month);
        const amount = (p: (typeof plans)[number]) =>
          amountOf(p.plan, monthsBetween(p.first, month) + 1);
        const sum = (list: typeof plans, mine: boolean) =>
          Math.round(list.reduce((acc, p) => acc + amount(p) * (mine ? p.ratio : 1), 0));
        return {
          month,
          total_cents: sum(paying, false),
          my_cents: sum(paying, true),
          ending_cents: sum(ending, false),
          my_ending_cents: sum(ending, true),
          ending_count: ending.length,
        };
      }),
    };
    return HttpResponse.json(body);
  }),

  http.get(wsUrl('/installment-plans/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const row = findPlan(auth.ws, params.id);
    if (!row) return notFound();
    const monthParam = new URL(request.url).searchParams.get('month');
    const month = monthParam ? `${monthParam.slice(0, 7)}-01` : currentReferenceMonth(auth.ws);
    const plan = planView(row, month);
    const body: InstallmentPlanDetail = {
      ...plan,
      installments: planInstallments(auth.ws, plan),
    };
    return HttpResponse.json(body);
  }),

  http.patch(wsUrl('/installment-plans/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = findPlan(auth.ws, params.id);
    if (!row) return notFound();
    const parsed = await parseBody(request, updatePlanSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    if (row.cancelled_at) return businessRule('plan_cancelled');
    const personId =
      body.counterparty_person_id === undefined
        ? row.counterparty_person_id
        : body.counterparty_person_id;
    const accountId = body.account_id === undefined ? row.account_id : body.account_id;
    if (body.counterparty_person_id !== undefined) {
      const problem = personProblem(auth.ws, row.type, personId);
      if (problem) return problem;
    }
    if (
      row.type === 'expense' &&
      (body.account_id !== undefined || body.counterparty_person_id !== undefined)
    ) {
      const problem = accountProblem(auth.ws, accountId, personId);
      if (problem) return problem;
    }
    const count = body.installments_count ?? row.installments_count;
    const amounts = patchedAmounts(row, body, count);
    if ('error' in amounts) return amounts.error;
    const split = templateSplit(auth.ws, body, amounts.installment_amount_cents, row);
    if (split instanceof Response) return split;
    const first = body.first_reference_month ?? row.first_reference_month;

    // D-002 do backend: o novo início não pode repetir o número de uma parcela de ciclo fechado.
    if (first !== row.first_reference_month) {
      const closedNumbers = new Set(
        db.transactions
          .filter(
            (tx) =>
              tx.installment_plan_id === row.id &&
              inWorkspace(db.cycles, auth.ws).some(
                (c) => c.id === tx.cycle_id && c.status === 'closed',
              ),
          )
          .map((tx) => tx.installment_number),
      );
      for (const cycle of inWorkspace(db.cycles, auth.ws)) {
        if (cycle.status === 'closed') continue;
        const n = monthsBetween(first, cycle.reference_month) + 1;
        if (n >= 1 && n <= count && closedNumbers.has(n)) {
          return businessRule('installment_number_in_closed_cycle', {
            field: 'first_reference_month',
            installment_number: n,
          });
        }
      }
    }

    Object.assign(row, {
      ...(body.description !== undefined ? { description: body.description } : {}),
      account_id: accountId,
      counterparty_person_id: personId,
      due_day: personId ? (body.due_day === undefined ? row.due_day : body.due_day) : null,
      ...(body.category_id !== undefined ? { category_id: body.category_id } : {}),
      ...split,
      ...(body.purchase_date !== undefined ? { purchase_date: body.purchase_date } : {}),
      installments_count: count,
      ...amounts,
      first_reference_month: first,
      last_reference_month: addMonths(first, count - 1),
    });
    const account = db.accounts.find((a) => a.id === row.account_id);
    row.account_name = account?.name ?? null;

    let updated = 0;
    let deleted = 0;
    for (const { tx, cycle } of writableInstallments(auth.ws, row.id)) {
      const n = monthsBetween(first, cycle.reference_month) + 1;
      if (n < 1 || n > count) {
        db.transactions.splice(db.transactions.indexOf(tx), 1);
        db.deletedTransactions.push(tx);
        deleted += 1;
        continue;
      }
      const amount = amountOf(row, n);
      const shares = generatedShares(auth.ws, row, row.installment_amount_cents, amount);
      Object.assign(tx, {
        description: row.description,
        account_id: row.account_id,
        counterparty_person_id: row.counterparty_person_id,
        due_date: tx.custom_dates ? tx.due_date : dueDate(row, cycle),
        category_id: row.category_id,
        amount_cents: amount,
        split_rule_id: row.split_rule_id,
        shares,
        my_amount_cents: amount - shares.reduce((sum, x) => sum + x.amount_cents, 0),
        installment_number: n,
        installments_count: count,
        updated_at: now(),
      });
      updated += 1;
    }
    const plan = planView(row, currentReferenceMonth(auth.ws));
    const createdCount = generateInstallments(auth.ws, plan, auth.user.id);
    return HttpResponse.json({ plan, updated, created: createdCount, deleted });
  }),

  http.post(wsUrl('/installment-plans/:id/cancel'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = findPlan(auth.ws, params.id);
    if (!row) return notFound();
    const text = await request.text();
    const body = (text ? JSON.parse(text) : null) as {
      effective_reference_month?: string;
    } | null;
    if (row.cancelled_at) {
      return HttpResponse.json({ plan: planView(row, currentReferenceMonth(auth.ws)), deleted: 0 });
    }
    const effective =
      body?.effective_reference_month ?? addMonths(currentReferenceMonth(auth.ws), 1);
    row.cancelled_at = now();
    let deleted = 0;
    for (const { tx, cycle } of writableInstallments(auth.ws, row.id)) {
      if (cycle.reference_month < effective) continue;
      db.transactions.splice(db.transactions.indexOf(tx), 1);
      db.deletedTransactions.push(tx);
      deleted += 1;
    }
    return HttpResponse.json({ plan: planView(row, currentReferenceMonth(auth.ws)), deleted });
  }),

  /** Excluir (BE-178): tudo ou nada; parcela em ciclo fechado recusa. */
  http.delete(wsUrl('/installment-plans/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = findPlan(auth.ws, params.id);
    if (!row) return notFound();
    const installments = db.transactions.filter((tx) => tx.installment_plan_id === row.id);
    const closed = inWorkspace(db.cycles, auth.ws)
      .filter((c) => c.status === 'closed' && installments.some((tx) => tx.cycle_id === c.id))
      .sort((a, b) => a.reference_month.localeCompare(b.reference_month))
      .map(({ id, label }) => ({ id, label }));
    if (closed.length > 0) return businessRule('installments_in_closed_cycles', { cycles: closed });
    for (const tx of installments) {
      db.transactions.splice(db.transactions.indexOf(tx), 1);
      db.deletedTransactions.push(tx);
    }
    db.plans.splice(db.plans.indexOf(row), 1);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(wsUrl('/installment-plans'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createPlanSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    if (body.id && db.plans.some((p) => p.id === body.id)) {
      return errorResponse(409, 'DUPLICATE_ID');
    }
    const amounts = newAmounts(body, body.installments_count);
    if ('error' in amounts) return amounts.error;
    const split = templateSplit(auth.ws, body, amounts.installment_amount_cents);
    if (split instanceof Response) return split;
    if (
      body.current_installment !== undefined &&
      body.current_installment > body.installments_count
    ) {
      return businessRule('current_out_of_range', { field: 'current_installment' });
    }
    const first =
      body.first_reference_month ??
      (body.current_installment !== undefined && body.current_reference_month
        ? addMonths(body.current_reference_month, -(body.current_installment - 1))
        : undefined);
    if (!first) return businessRule('start_required', { field: 'first_reference_month' });
    const type = body.type ?? 'expense';
    const account = inWorkspace(db.accounts, auth.ws).find((a) => a.id === body.account_id);
    const problem = personProblem(auth.ws, type, body.counterparty_person_id);
    if (problem) return problem;
    if (type === 'income') {
      if (body.account_id) return businessRule('account_not_allowed', { field: 'account_id' });
      if (body.split_rule_id || body.shares?.length) {
        return businessRule('income_cannot_be_split', { field: 'shares' });
      }
    } else {
      const refused = accountProblem(auth.ws, body.account_id, body.counterparty_person_id);
      if (refused) return refused;
    }

    const row: Scoped<InstallmentPlan> = {
      ...planStatusless({
        id: body.id ?? crypto.randomUUID(),
        description: body.description,
        type,
        account_id: account?.id ?? null,
        account_name: account?.name ?? null,
        counterparty_person_id: body.counterparty_person_id ?? null,
        counterparty_person_name: null,
        due_day: body.due_day ?? null,
        category_id: body.category_id ?? null,
        ...split,
        ...amounts,
        installments_count: body.installments_count,
        first_reference_month: first,
        last_reference_month: addMonths(first, body.installments_count - 1),
        purchase_date: body.purchase_date ?? null,
        cancelled_at: null,
      }),
      workspace_id: auth.ws,
    };
    db.plans.push(row);
    const plan = planView(row, currentReferenceMonth(auth.ws));
    const generated = generateInstallments(auth.ws, plan, auth.user.id);
    return created(
      { plan, generated_transactions: generated },
      `/v1/workspaces/${auth.ws}/installment-plans/${plan.id}`,
    );
  }),
];
