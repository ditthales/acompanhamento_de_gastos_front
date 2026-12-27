import { useId } from 'react';
import type { CategoryTotals } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import classes from './CategoryCharts.module.css';

/**
 * A conta que leva do total por categoria às despesas do "Resumo do mês" (FE-147). O gráfico soma o que
 * foi lançado, e o resumo, o que há a pagar (D-020 do backend). Só entram as parcelas diferentes de
 * zero; sem nenhuma, os dois totais são iguais e a conta não aparece.
 *
 * `swatch`: a pizza está na tela, e a linha do reservado serve também de legenda da fatia dele.
 */
export function CategoryReconciliation({
  reconciliation: r,
  swatch,
}: {
  reconciliation: CategoryTotals['reconciliation'];
  swatch: boolean;
}) {
  const titleId = useId();
  const parts = [
    {
      key: 'people',
      cents: r.people_cents,
      hint:
        r.people_cents < 0
          ? t('dashboard.categories.sum.peopleLess')
          : t('dashboard.categories.sum.peopleMore'),
      name: t('dashboard.categories.sum.people'),
    },
    {
      key: 'statement',
      cents: r.statement_carried_in_cents,
      name: t('dashboard.categories.sum.statement'),
    },
    {
      key: 'adjustments',
      cents: r.statement_adjustments_cents,
      hint: t('dashboard.categories.sum.adjustmentsHint'),
      name: t('dashboard.categories.sum.adjustments'),
    },
    { key: 'goals', cents: r.goal_contributions_cents, name: t('dashboard.categories.sum.goals') },
    { key: 'reserved', cents: r.budget_reserved_cents, name: t('dashboard.categories.reserved') },
  ].filter((p) => p.cents !== 0);
  if (parts.length === 0) return null;

  return (
    <div className={classes.sum}>
      <p id={titleId} className={classes.sumTitle}>
        {t('dashboard.categories.sum.title')}
      </p>
      {/* Lista, e não tabela: o leitor de tela lê o nome e o valor de cada linha juntos. */}
      <ul aria-labelledby={titleId} className={classes.sumList}>
        <li className={classes.sumRow}>
          <span>{t('dashboard.categories.sum.byCategory')}</span>{' '}
          <span className={classes.num}>{formatMoney(r.expenses_cents)}</span>
        </li>
        {parts.map((p) => (
          <li key={p.key} className={classes.sumRow}>
            <span>
              {swatch && p.key === 'reserved' && (
                <span className={classes.dotSwatch} data-inline aria-hidden="true" />
              )}
              {p.name}
              {p.hint && <span className={classes.balanceHint}>{p.hint}</span>}
            </span>{' '}
            <span className={classes.num}>{formatMoney(p.cents, { sign: 'always' })}</span>
          </li>
        ))}
        <li className={classes.sumRow} data-total>
          <span>{t('dashboard.categories.sum.result')}</span>{' '}
          <span className={classes.num}>{formatMoney(r.total_expense_cents)}</span>
        </li>
      </ul>
    </div>
  );
}
