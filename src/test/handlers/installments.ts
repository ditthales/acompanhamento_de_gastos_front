import { http, HttpResponse, type RequestHandler } from 'msw';
import type {
  InstallmentPlan,
  InstallmentPlanList,
  PlanState,
  PlanStatus,
} from '@/features/installments/types';
import { monthsBetween } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
import { access, errorResponse, wsUrl } from './shared';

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

/** Quem termina primeiro, depois a descrição (BE-080). */
const byEnd = (a: InstallmentPlan, b: InstallmentPlan) =>
  a.last_reference_month.localeCompare(b.last_reference_month) ||
  a.description.localeCompare(b.description, 'pt-BR');

const STATES = ['active', 'not_started', 'finished', 'cancelled', 'all'];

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
];
