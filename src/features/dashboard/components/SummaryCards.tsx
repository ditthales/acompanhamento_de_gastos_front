import { Button, Skeleton, Stack, Text, VisuallyHidden } from '@mantine/core';
import type { CSSProperties } from 'react';
import { errorMessage } from '@/api/errors';
import { useCycleSummary } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import classes from './SummaryCards.module.css';

/**
 * Resumo do mês (FE-040): A receber − A pagar = Saldo projetado (BE-058), com o que há no banco na
 * frente, se foi informado (FE-161), mais os totais do ciclo, o que passou do combinado para o
 * próximo (FE-146) e quantos itens do checklist já foram pagos. Os valores vêm prontos do servidor;
 * a invalidação do ciclo (`invalidateCycle`) atualiza tudo depois de marcar um item.
 */
export function SummaryCards({ cycleId }: { cycleId: string }) {
  const summary = useCycleSummary(cycleId);

  if (summary.isLoadingError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('dashboard.summary.loadError')} {errorMessage(summary.error)}
        </Text>
        <Button variant="default" onClick={() => void summary.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!summary.data) {
    return <Skeleton height={112} role="status" aria-label={t('app.loading')} />;
  }

  const s = summary.data;
  const negative = s.projected_balance_cents < 0;
  const paid = s.items_count - s.pending_count;
  const balanceColor = negative ? 'var(--mantine-color-red-8)' : 'var(--mantine-color-teal-8)';

  return (
    <div className={classes.summary}>
      <div className={classes.equation} data-bank={s.bank_balance_cents !== null || undefined}>
        {s.bank_balance_cents !== null && (
          <>
            <div className={classes.term}>
              <span className={classes.label}>{t('dashboard.summary.bank')}</span>
              <span className={classes.value}>{formatMoney(s.bank_balance_cents)}</span>
            </div>
            <span className={classes.operator} aria-hidden="true">
              +
            </span>
            <VisuallyHidden>{t('dashboard.summary.plus')}</VisuallyHidden>
          </>
        )}
        <div className={classes.term}>
          <span className={classes.label}>{t('dashboard.summary.income')}</span>
          <span className={classes.value}>{formatMoney(s.pending_income_cents)}</span>
        </div>
        <span className={classes.operator} aria-hidden="true">
          −
        </span>
        <VisuallyHidden>{t('dashboard.summary.minus')}</VisuallyHidden>
        <div className={classes.term}>
          <span className={classes.label}>{t('dashboard.summary.expense')}</span>
          <span className={classes.value}>{formatMoney(s.pending_expense_cents)}</span>
        </div>
        <span className={classes.operator} aria-hidden="true">
          =
        </span>
        <VisuallyHidden>{t('dashboard.summary.equals')}</VisuallyHidden>
        <div
          className={`${classes.term} ${classes.result}`}
          style={{ '--balance-color': balanceColor } as CSSProperties}
          data-negative={negative || undefined}
        >
          <span className={classes.label}>{t('dashboard.summary.balance')}</span>
          <span className={classes.value} aria-hidden={negative || undefined}>
            {formatMoney(s.projected_balance_cents)}
          </span>
          {negative && (
            <VisuallyHidden>
              {t('dashboard.summary.balanceNegative', {
                value: formatMoney(s.projected_balance_cents),
              })}
            </VisuallyHidden>
          )}
        </div>
      </div>
      <div className={classes.footer}>
        <span>
          {s.items_count === 0
            ? t('dashboard.summary.empty')
            : t('dashboard.summary.totals', {
                income: formatMoney(s.total_income_cents),
                expense: formatMoney(s.total_expense_cents),
              })}
          {s.deferred_income_cents > 0 && (
            <span className={classes.note}>
              {t('dashboard.summary.deferred', { value: formatMoney(s.deferred_income_cents) })}
            </span>
          )}
          {s.budget_reserved_cents > 0 && (
            <span className={classes.note}>
              {t('dashboard.summary.reserved', { value: formatMoney(s.budget_reserved_cents) })}
            </span>
          )}
        </span>
        {s.items_count > 0 && (
          <span className={classes.progress}>
            <progress
              className={classes.bar}
              value={paid}
              max={s.items_count}
              aria-label={t('dashboard.summary.progressLabel')}
            />
            <span>{t('dashboard.summary.progress', { paid, total: s.items_count })}</span>
          </span>
        )}
      </div>
    </div>
  );
}
