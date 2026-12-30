import { t } from '@/i18n/pt-BR';
import { addMonths, formatMonth, monthsBetween } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { Goal } from '../types';

type ForecastFields = Pick<
  Goal,
  'remaining_cents' | 'months_left' | 'expected_date' | 'monthly_contribution_cents'
>;

export type GoalState = 'open' | 'reached' | 'unplanned' | 'planned';

/** Sem alvo (BE-215), chegou ao alvo, sem aporte mensal (não há previsão) ou a caminho. */
export function goalState({
  remaining_cents,
  months_left,
}: Pick<Goal, 'remaining_cents' | 'months_left'>): GoalState {
  if (remaining_cents === null) return 'open';
  if (remaining_cents === 0) return 'reached';
  return months_left === null ? 'unplanned' : 'planned';
}

export const monthsText = (months: number) =>
  months === 1 ? t('goals.oneMonth') : t('goals.months', { count: months });

/**
 * "Faltam R$ 9.000,00 · 18 meses · jun/28", só com os campos da API (BE-124). Sem alvo não há previsão:
 * "Sem alvo · R$ 300,00 por mês".
 */
export function goalForecast(goal: ForecastFields): string {
  const state = goalState(goal);
  if (state === 'reached') return t('goals.reached');
  if (goal.remaining_cents === null) {
    const monthly = goal.monthly_contribution_cents;
    return [
      t('goals.noTarget'),
      monthly > 0 && t('goals.perMonth', { amount: formatMoney(monthly) }),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return [
    t('goals.remaining', { amount: formatMoney(goal.remaining_cents) }),
    state === 'unplanned' ? t('goals.unplanned') : monthsText(goal.months_left!),
    goal.expected_date && formatMonth(goal.expected_date),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Ordem da lista: o alvo mais próximo primeiro, depois as sem previsão, as sem alvo, as atingidas e, por
 * último, as arquivadas. Empate: nome.
 */
export function sortGoals(goals: readonly Goal[]): Goal[] {
  const rank = (g: Goal) =>
    g.archived_at ? 4 : { planned: 0, unplanned: 1, open: 2, reached: 3 }[goalState(g)];
  return [...goals].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.months_left ?? 0) - (b.months_left ?? 0) ||
      a.name.localeCompare(b.name, 'pt-BR'),
  );
}

/**
 * O efeito de um aporte (+) ou retirada (−) na previsão, antes de confirmar (FE-094): a conta do
 * BE-124 (o que falta ÷ aporte mensal, para cima) a partir do mês base da própria previsão. `null`
 * sem alvo ou sem aporte mensal, quando não há previsão a mudar. Depois de gravar, vale a da API.
 */
export function movementEffect(
  goal: Pick<
    Goal,
    | 'target_cents'
    | 'balance_cents'
    | 'monthly_contribution_cents'
    | 'remaining_cents'
    | 'months_left'
    | 'expected_date'
  >,
  amountCents: number,
  currentMonth: string,
): string | null {
  if (goal.target_cents === null) return null;
  const remaining = Math.max(goal.target_cents - goal.balance_cents - amountCents, 0);
  if (remaining === 0) {
    return t(goal.remaining_cents === 0 ? 'goals.movement.stillReached' : 'goals.movement.reaches');
  }
  if (goal.monthly_contribution_cents === 0) return null;
  const { expected_date: from, months_left: left } = goal;
  const base = from && left ? addMonths(from, -left) : currentMonth;
  const to = addMonths(base, Math.ceil(remaining / goal.monthly_contribution_cents));
  if (!from) return t('goals.movement.newDate', { to: formatMonth(to) });
  if (monthsBetween(from, to) === 0) return t('goals.movement.sameDate', { to: formatMonth(to) });
  return t('goals.movement.moves', { from: formatMonth(from), to: formatMonth(to) });
}
