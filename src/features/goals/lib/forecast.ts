import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { Goal } from '../types';

type ForecastFields = Pick<Goal, 'remaining_cents' | 'months_left' | 'expected_date'>;

export type GoalState = 'reached' | 'unplanned' | 'planned';

/** Chegou ao alvo, sem aporte mensal (não há previsão) ou a caminho. */
export function goalState({ remaining_cents, months_left }: ForecastFields): GoalState {
  if (remaining_cents === 0) return 'reached';
  return months_left === null ? 'unplanned' : 'planned';
}

export const monthsText = (months: number) =>
  months === 1 ? t('goals.oneMonth') : t('goals.months', { count: months });

/** "Faltam R$ 9.000,00 · 18 meses · jun/28", só com os campos da API (BE-124). */
export function goalForecast(goal: ForecastFields): string {
  const state = goalState(goal);
  if (state === 'reached') return t('goals.reached');
  return [
    t('goals.remaining', { amount: formatMoney(goal.remaining_cents) }),
    state === 'unplanned' ? t('goals.unplanned') : monthsText(goal.months_left!),
    goal.expected_date && formatMonth(goal.expected_date),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Ordem da lista: o alvo mais próximo primeiro, depois as sem previsão, as atingidas e, por último,
 * as arquivadas. Empate: nome.
 */
export function sortGoals(goals: readonly Goal[]): Goal[] {
  const rank = (g: Goal) =>
    g.archived_at ? 3 : { planned: 0, unplanned: 1, reached: 2 }[goalState(g)];
  return [...goals].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.months_left ?? 0) - (b.months_left ?? 0) ||
      a.name.localeCompare(b.name, 'pt-BR'),
  );
}
