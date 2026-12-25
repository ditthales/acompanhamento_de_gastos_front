import type { CSSProperties } from 'react';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { InstallmentPlanList, Responsibility } from '../types';
import classes from './InstallmentTotals.module.css';

export interface InstallmentTotalsProps {
  totals: InstallmentPlanList['totals'];
  referenceMonth: string;
  /** O que me pagam (FE-135): só as duas somas, porque receita não se divide. */
  income?: boolean;
}

const GROUPS: Responsibility[] = ['mine', 'shared', 'others'];

/**
 * Cartões de topo de Prestações (FE-060), de `totals` (BE-080): por mês, saldo devedor e por
 * responsável. São sempre os planos em andamento no mês, qualquer que seja o filtro de situação.
 */
export function InstallmentTotals({
  totals,
  referenceMonth,
  income = false,
}: InstallmentTotalsProps) {
  if (income) {
    const month = formatMonth(referenceMonth);
    return (
      <section
        className={classes.strip}
        data-pair
        aria-label={t('installments.income.totalsLabel', { month })}
      >
        <div className={classes.block}>
          <span className={classes.label}>{t('installments.income.monthly')}</span>
          <span className={classes.value}>{formatMoney(totals.monthly_cents)}</span>
        </div>
        <div className={classes.block}>
          <span className={classes.label}>{t('installments.income.outstanding')}</span>
          <span className={classes.value}>{formatMoney(totals.outstanding_cents)}</span>
          <span className={classes.sub}>{t('installments.income.afterMonth', { month })}</span>
        </div>
      </section>
    );
  }
  const groups = totals.by_responsibility;
  const sum = GROUPS.reduce((acc, g) => acc + Math.max(0, groups[g].monthly_cents), 0);
  return (
    <section
      className={classes.strip}
      aria-label={t('installments.totals.label', { month: formatMonth(referenceMonth) })}
    >
      <div className={classes.block}>
        <span className={classes.label}>{t('installments.totals.monthly')}</span>
        <span className={classes.value}>{formatMoney(totals.monthly_cents)}</span>
        <span className={classes.sub}>
          {t('installments.totals.mine', { amount: formatMoney(totals.my_monthly_cents) })}
        </span>
      </div>
      <div className={classes.block}>
        <span className={classes.label}>{t('installments.totals.outstanding')}</span>
        <span className={classes.value}>{formatMoney(totals.outstanding_cents)}</span>
        <span className={classes.sub}>
          {t('installments.totals.mine', { amount: formatMoney(totals.my_outstanding_cents) })}
        </span>
      </div>
      <div className={classes.block}>
        <span className={classes.label}>{t('installments.totals.byResponsibility')}</span>
        <div className={classes.bar} aria-hidden="true">
          {sum > 0 &&
            GROUPS.filter((g) => groups[g].monthly_cents > 0).map((g) => (
              <span
                key={g}
                className={classes.slice}
                data-tone={g}
                style={{ '--share': groups[g].monthly_cents / sum } as CSSProperties}
              />
            ))}
        </div>
        <dl className={classes.legend}>
          {GROUPS.map((g) => (
            <div key={g} data-tone={g}>
              <dt>{t(`installments.responsibility.${g}`)}</dt>
              <dd>
                {g === 'shared'
                  ? t('installments.totals.sharedMine', {
                      amount: formatMoney(groups.shared.monthly_cents),
                      mine: formatMoney(groups.shared.my_monthly_cents),
                    })
                  : formatMoney(groups[g].monthly_cents)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
