import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { CycleBudget } from '../types';
import classes from './CycleBudgets.module.css';

/** O que falta ou passou, por extenso: "restam R$ 80,00", "passou R$ 40,00" ou "fechado". */
export function remainingText({ remaining_cents, spent_cents, is_closed }: CycleBudget): string {
  if (is_closed) return t('dashboard.budgets.closed');
  if (remaining_cents < 0) {
    return t('dashboard.budgets.over', { value: formatMoney(-remaining_cents) });
  }
  if (remaining_cents === 0 && spent_cents > 0) return t('dashboard.budgets.reached');
  return t('dashboard.budgets.remaining', { value: formatMoney(remaining_cents) });
}

export const usageText = ({ spent_cents, limit_cents }: CycleBudget) =>
  t('dashboard.budgets.usage', {
    spent: formatMoney(spent_cents),
    limit: formatMoney(limit_cents),
  });

/**
 * Barra do gasto contra o limite (FE-091). Até o limite, a trilha inteira é o limite. Passou, a
 * barra ocupa a trilha toda e uma marca mostra onde o limite estava: em 130%, a marca fica a 77%.
 * A leitura acessível é `role="meter"` com os valores por extenso.
 */
export function BudgetBar({ budget }: { budget: CycleBudget }) {
  const { limit_cents: limit, spent_cents: spent, status } = budget;
  const over = status === 'over';
  const max = Math.max(limit, 1);
  return (
    <div
      className={classes.track}
      data-status={status}
      role="meter"
      aria-label={t('dashboard.budgets.meter', { name: budget.name })}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(Math.max(spent, 0), max)}
      aria-valuetext={`${usageText(budget)}, ${remainingText(budget)}`}
    >
      <span
        className={classes.fill}
        data-testid="budget-fill"
        style={{ width: `${over ? 100 : Math.min(budget.percent * 100, 100)}%` }}
      />
      {over && limit > 0 && (
        <span className={classes.limitMark} style={{ left: `${(limit / spent) * 100}%` }} />
      )}
    </div>
  );
}
