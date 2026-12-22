import { VisuallyHidden } from '@mantine/core';
import { MoneyText } from '@/components/MoneyText';
import { t } from '@/i18n/pt-BR';
import type { TransactionTotals } from '../types';
import classes from './Transactions.module.css';

/** `total`: valor cheio. `mine`: só a minha parte. */
export type TotalShare = 'total' | 'mine';

/** Quanto entrou e quanto saiu, no valor cheio ou só a minha parte. */
export const flowOf = (
  totals: Omit<TransactionTotals, 'count'> | null | undefined,
  share: TotalShare,
) =>
  share === 'mine'
    ? { income: totals?.my_income_cents ?? 0, expense: totals?.my_expense_cents ?? 0 }
    : { income: totals?.income_cents ?? 0, expense: totals?.expense_cents ?? 0 };

export interface FlowTotalProps {
  income: number;
  /** Negativo quando os estornos passam das despesas. */
  expense: number;
}

/**
 * Total de um grupo ou do rodapé (FE-086): receita e despesa nunca se somam. Com as duas, "Entrou" e
 * "Saiu"; com uma só, o valor, e a receita leva o sinal de mais.
 */
export function FlowTotal({ income, expense }: FlowTotalProps) {
  if (income !== 0 && expense !== 0) {
    return (
      <span className={classes.flow}>
        <span>
          {t('transactions.list.in')} <MoneyText cents={income} />
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {t('transactions.list.out')} <MoneyText cents={expense} />
        </span>
      </span>
    );
  }
  if (income !== 0) {
    return (
      <span>
        <VisuallyHidden>{t('transactions.list.in')} </VisuallyHidden>
        <MoneyText cents={income} sign="always" />
      </span>
    );
  }
  return <MoneyText cents={expense} />;
}
