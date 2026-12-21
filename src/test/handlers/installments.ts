import { http, HttpResponse, type RequestHandler } from 'msw';
import type {
  InstallmentPlan,
  InstallmentPlanList,
  PlanState,
  PlanStatus,
} from '@/features/installments/types';
import { createPlanSchema } from '@/features/installments/schemas';
import type { Cycle } from '@/features/cycles/types';
import { addMonths, clampDay, monthsBetween, parseIsoDate, toIsoDate } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { makeTransaction } from '../factories';
import { access, businessRule, created, errorResponse, now, parseBody, wsUrl } from './shared';

/** Mês de referência padrão (BE-080): o do ciclo `open`, ou o mês corrente. */
export function currentReferenceMonth(ws: string): string {
  const open = inWorkspace(db.cycles, ws).find((c) => c.status === 'open');
  return open?.reference_month ?? `${new Date().toISOString().slice(0, 7)}-01`;
}

/** `self_ratio(split_rule_id)`: 1 sem regra; a proporção do "eu" na regra (0 se não participa). */
export function selfRatio(ws: string, splitRuleId: string | null): number {
  if (!splitRuleId) return 1;
  const rule = inWorkspace(db.splitRules, ws).find((r) => r.id === splitRuleId);
  return rule?.participants.find((p) => p.is_self)?.ratio ?? 0;
}

/** `planStatus` do backend: a situação do plano no mês de referência. */
export function planStatus(
  plan: Pick<
    InstallmentPlan,
    'installment_amount_cents' | 'installments_count' | 'first_reference_month' | 'cancelled_at'
  >,
  referenceMonth: string,
  myRatio: number,
): PlanStatus {
  const amount = plan.installment_amount_cents;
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
  const outstanding = remaining * amount;
  return {
    reference_month: referenceMonth,
    state,
    current_number: currentNumber,
    remaining,
    outstanding_cents: outstanding,
    my_ratio: myRatio,
    my_installment_cents: Math.round(amount * myRatio),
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
    status: planStatus(plan, month, selfRatio(row.workspace_id, plan.split_rule_id)),
  };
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

/**
 * Gera as parcelas nos ciclos que existem e aceitam escrita (BE-087): uma por ciclo cujo mês cai
 * no intervalo do plano, com as partes da regra. Devolve quantas criou.
 */
export function generateInstallments(ws: string, plan: InstallmentPlan, userId: string): number {
  const account = db.accounts.find((a) => a.id === plan.account_id);
  const rule = plan.split_rule_id
    ? inWorkspace(db.splitRules, ws).find((r) => r.id === plan.split_rule_id)
    : undefined;
  const shares = (rule?.participants ?? [])
    .filter((p) => !p.is_self)
    .map((p) => ({
      person_id: p.person_id,
      person_name: p.person_name,
      amount_cents: Math.round(plan.installment_amount_cents * p.ratio),
    }));
  let count = 0;
  for (const cycle of inWorkspace(db.cycles, ws)) {
    if (cycle.status === 'closed') continue;
    const n = monthsBetween(plan.first_reference_month, cycle.reference_month) + 1;
    if (n < 1 || n > plan.installments_count) continue;
    if (db.transactions.some((t) => t.installment_plan_id === plan.id && t.cycle_id === cycle.id)) {
      continue;
    }
    const purchaseInCycle =
      plan.purchase_date !== null &&
      plan.purchase_date >= cycle.start_date &&
      plan.purchase_date <= cycle.end_date;
    const timestamp = now();
    db.transactions.push({
      ...makeTransaction({
        cycle_id: cycle.id,
        type: 'expense',
        account_id: plan.account_id,
        category_id: plan.category_id,
        description: plan.description,
        amount_cents: plan.installment_amount_cents,
        occurred_on: n === 1 && purchaseInCycle ? plan.purchase_date! : cycle.start_date,
        due_date:
          account && account.kind !== 'credit_card' && account.due_day
            ? dayInCycle(cycle, account.due_day)
            : null,
        split_rule_id: plan.split_rule_id,
        shares,
        my_amount_cents:
          plan.installment_amount_cents - shares.reduce((sum, x) => sum + x.amount_cents, 0),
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
    const plans = db.plans
      .filter((p) => p.workspace_id === auth.ws && (!accountId || p.account_id === accountId))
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
    for (const { installment_amount_cents: amount, status } of plans) {
      if (status.state !== 'active') continue;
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

  http.post(wsUrl('/installment-plans'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createPlanSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    if (body.id && db.plans.some((p) => p.id === body.id)) {
      return errorResponse(409, 'DUPLICATE_ID');
    }
    const amount =
      body.installment_amount_cents ??
      (body.total_amount_cents !== undefined
        ? Math.round(body.total_amount_cents / body.installments_count)
        : undefined);
    if (amount === undefined) {
      return businessRule('amount_required', { field: 'installment_amount_cents' });
    }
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
    const account = inWorkspace(db.accounts, auth.ws).find((a) => a.id === body.account_id);
    if (!account) {
      return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'account_id', issue: 'not_found' }]);
    }
    if (account.archived_at) return businessRule('account_archived', { field: 'account_id' });

    const row: Scoped<InstallmentPlan> = {
      ...planStatusless({
        id: body.id ?? crypto.randomUUID(),
        description: body.description,
        account_id: account.id,
        account_name: account.name,
        category_id: body.category_id ?? null,
        split_rule_id: body.split_rule_id ?? null,
        installment_amount_cents: amount,
        installments_count: body.installments_count,
        first_reference_month: first,
        last_reference_month: addMonths(first, body.installments_count - 1),
        total_amount_cents: body.total_amount_cents ?? null,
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
