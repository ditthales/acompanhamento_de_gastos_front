import type { CSSProperties } from 'react';
import { t } from '@/i18n/pt-BR';
import { addMonths, formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { PlanSummaryData } from '../lib/plan-math';
import classes from './PlanSummary.module.css';

const MAX_CELLS = 60;

/** Resumo antes de salvar (FE-061): parcela X de Y no mês, término e saldo depois dela. */
export function PlanSummary({
  summary,
  income = false,
}: {
  summary: PlanSummaryData;
  /** O que uma pessoa me paga (FE-135): "falta receber" no lugar de "saldo devedor". */
  income?: boolean;
}) {
  const { current, count, referenceMonth, lastMonth, outstandingCents } = summary;
  const firstMonth = addMonths(referenceMonth, -(current - 1));
  return (
    <section className={classes.summary} aria-label={t('installments.form.summaryLabel')}>
      {count <= MAX_CELLS ? (
        <div className={classes.ruler} aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <span
              key={i}
              className={classes.cell}
              data-step={i + 1 < current ? 'past' : i + 1 === current ? 'current' : 'future'}
            />
          ))}
        </div>
      ) : (
        <div
          className={classes.bar}
          aria-hidden="true"
          style={{ '--done': current / count } as CSSProperties}
        />
      )}
      <div className={classes.ends} aria-hidden="true">
        <span>{formatMonth(firstMonth)}</span>
        <span>{formatMonth(lastMonth)}</span>
      </div>
      <p className={classes.text} style={{ margin: 0 }}>
        {t('installments.form.summary', {
          current,
          count,
          month: formatMonth(referenceMonth),
          last: formatMonth(lastMonth),
        })}{' '}
        {outstandingCents > 0
          ? t(
              income
                ? 'installments.income.form.summaryOutstanding'
                : 'installments.form.summaryOutstanding',
              { amount: formatMoney(outstandingCents) },
            )
          : t(income ? 'installments.income.form.summaryDone' : 'installments.form.summaryDone')}
      </p>
    </section>
  );
}
