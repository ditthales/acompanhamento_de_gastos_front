import { Anchor, UnstyledButton } from '@mantine/core';
import { IconTargetArrow } from '@tabler/icons-react';
import { Link } from 'react-router';
import type { ChecklistItem } from '@/features/cycles/types';
import classes from '@/features/dashboard/components/Checklist.module.css';
import { budgetHref } from '@/features/dashboard/hooks/useCategoryTotals';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useCloseBudget } from '../hooks/useCloseBudget';
import { budgetId } from '../types';

export type BudgetChecklistEntry = Extract<ChecklistItem, { item_kind: 'budget' }>;

export const isBudgetItem = (item: ChecklistItem): item is BudgetChecklistEntry =>
  item.item_kind === 'budget';

/**
 * O que falta gastar de um orçamento, no checklist (FE-126). Não tem caixa, porque não se paga: o
 * valor diminui com os gastos, e fechar o orçamento tira o resto das despesas do ciclo.
 */
export function BudgetChecklistItem({
  item,
  cycleId,
  canClose,
}: {
  item: BudgetChecklistEntry;
  cycleId: string;
  /** Pode fechar (editor e ciclo não fechado). */
  canClose: boolean;
}) {
  const { setClosed, isPending } = useCloseBudget(cycleId);
  // O reservado das filhas já tem as linhas delas, então sai do valor desta.
  const inChildren = item.limit_cents - item.spent_cents - item.amount_cents;
  return (
    <li className={classes.item}>
      <IconTargetArrow size={20} stroke={1.5} className={classes.budgetIcon} aria-hidden="true" />
      <span className={classes.body}>
        <Anchor
          component={Link}
          to={budgetHref(cycleId, item.category_id)}
          className={classes.name}
          c="inherit"
        >
          {t('dashboard.budgets.checklistName', { name: item.label })}
        </Anchor>
        <span className={classes.meta}>
          {t('dashboard.budgets.checklistUsage', {
            spent: formatMoney(item.spent_cents),
            limit: formatMoney(item.limit_cents),
          })}
        </span>
        {inChildren > 0 && (
          <span className={classes.meta}>
            {t('dashboard.budgets.checklistChildren', { value: formatMoney(inChildren) })}
          </span>
        )}
        {canClose && (
          <UnstyledButton
            className={classes.budgetClose}
            disabled={isPending}
            aria-label={t('dashboard.budgets.closeLabel', { name: item.label })}
            onClick={() =>
              setClosed({ categoryId: budgetId(item.category_id), name: item.label, closed: true })
            }
          >
            {t('dashboard.budgets.checklistClose')}
          </UnstyledButton>
        )}
      </span>
      <span className={classes.amount}>{formatMoney(item.amount_cents)}</span>
      <span className={classes.spacer} aria-hidden="true" />
    </li>
  );
}
