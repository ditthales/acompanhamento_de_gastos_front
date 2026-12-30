import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { goalForecast, goalState } from '../lib/forecast';
import type { Goal } from '../types';
import classes from './Goals.module.css';

/** Saldo contra o alvo; sem alvo, nada a comparar. A leitura acessível é `role="meter"`, com os valores por extenso. */
export function GoalBar({ goal }: { goal: Goal }) {
  const { balance_cents: balance, target_cents: target } = goal;
  if (target === null) return null;
  return (
    <div
      className={classes.track}
      data-state={goal.archived_at ? 'archived' : goalState(goal)}
      role="meter"
      aria-label={t('goals.meter', { name: goal.name })}
      aria-valuemin={0}
      aria-valuemax={target}
      aria-valuenow={Math.min(balance, target)}
      aria-valuetext={`${t('goals.progress', {
        balance: formatMoney(balance),
        target: formatMoney(target),
      })}, ${goalForecast(goal)}`}
    >
      <span
        className={classes.fill}
        data-testid="goal-fill"
        style={{ width: `${Math.min((balance / target) * 100, 100)}%` }}
      />
    </div>
  );
}
