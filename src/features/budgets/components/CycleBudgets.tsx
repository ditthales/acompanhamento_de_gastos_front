import { Anchor, Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck, IconCircleX, IconLock } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { CategoryChip } from '@/components/CategoryChip';
import { useCan } from '@/features/auth/guards';
import { budgetHref } from '@/features/dashboard/hooks/useCategoryTotals';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useCloseBudget } from '../hooks/useCloseBudget';
import { useCycleBudgets } from '../hooks/useCycleBudgets';
import { budgetId, type CycleBudget } from '../types';
import { BudgetBar, remainingText, usageText } from './BudgetBar';
import classes from './CycleBudgets.module.css';

/** Quantos aparecem antes do "Ver todos". */
const PREVIEW = 5;
const BUDGETS_PATH = '/cadastros/orcamentos';

const STATUS_ICON = { ok: IconCircleCheck, near: IconAlertTriangle, over: IconCircleX };

/**
 * Orçamentos do ciclo no painel (FE-091), na ordem da API: passou, perto e tranquilo. Sem nenhum
 * limite, só quem pode editar vê uma linha com o atalho para o cadastro. Cada um pode ser fechado e
 * reaberto só neste ciclo (FE-126): fechado, só o gasto conta nas despesas.
 */
export function CycleBudgets({ cycleId, readOnly }: { cycleId: string; readOnly: boolean }) {
  const budgets = useCycleBudgets(cycleId);
  const canEdit = useCan('editor') && !readOnly;
  const [expanded, setExpanded] = useState(false);

  const items = budgets.data?.items;
  if (items?.length === 0 && !canEdit) return null;

  let content;
  if (items?.length === 0) {
    content = (
      <Text size="sm" c="dimmed">
        {t('dashboard.budgets.empty')}{' '}
        <Anchor component={Link} to={BUDGETS_PATH} inherit>
          {t('dashboard.budgets.define')}
        </Anchor>
      </Text>
    );
  } else if (budgets.data) {
    const { totals } = budgets.data;
    const all = budgets.data.items;
    content = (
      <>
        <ul className={classes.list} id="budgets-list" aria-labelledby="budgets-title">
          {(expanded ? all : all.slice(0, PREVIEW)).map((budget) => (
            <BudgetItem
              key={budgetId(budget.category_id)}
              cycleId={cycleId}
              budget={budget}
              canClose={canEdit}
            />
          ))}
        </ul>
        <div className={classes.footer}>
          <Text size="sm" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {t('dashboard.budgets.totals', {
              spent: formatMoney(totals.spent_cents),
              limit: formatMoney(totals.limit_cents),
            })}
            {totals.reserved_cents > 0 &&
              ` ${t('dashboard.budgets.reserved', { value: formatMoney(totals.reserved_cents) })}`}
          </Text>
          {all.length > PREVIEW && (
            <Button
              variant="subtle"
              size="compact-sm"
              aria-expanded={expanded}
              aria-controls="budgets-list"
              onClick={() => setExpanded((e) => !e)}
            >
              {expanded
                ? t('dashboard.budgets.showLess')
                : t('dashboard.budgets.showAll', { count: all.length })}
            </Button>
          )}
        </div>
      </>
    );
  } else if (budgets.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('dashboard.budgets.loadError')} {errorMessage(budgets.error)}
        </Text>
        <Button variant="default" onClick={() => void budgets.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = <Skeleton height={96} role="status" aria-label={t('app.loading')} />;
  }

  return (
    <section aria-labelledby="budgets-title">
      <Title order={2} size="h4" id="budgets-title" mb="sm">
        {t('dashboard.budgets.title')}
      </Title>
      {content}
    </section>
  );
}

function BudgetItem({
  cycleId,
  budget,
  canClose,
}: {
  cycleId: string;
  budget: CycleBudget;
  canClose: boolean;
}) {
  const { setClosed, isPending } = useCloseBudget(cycleId);
  const closed = budget.is_closed;
  const StatusIcon = closed ? IconLock : STATUS_ICON[budget.status];
  return (
    <li className={classes.item} data-status={budget.status} data-closed={closed || undefined}>
      <Link
        to={budgetHref(cycleId, budget.category_id)}
        className={classes.link}
        title={t('dashboard.categories.open', { name: budget.name })}
      >
        <CategoryChip category={budget} />
      </Link>
      <BudgetBar budget={budget} />
      <span className={classes.usage}>{usageText(budget)}</span>
      <span className={classes.status}>
        <StatusIcon size={16} aria-hidden="true" />
        {remainingText(budget)}
      </span>
      {canClose && (
        <Button
          variant="subtle"
          size="compact-xs"
          className={classes.action}
          disabled={isPending}
          aria-label={t(closed ? 'dashboard.budgets.reopenLabel' : 'dashboard.budgets.closeLabel', {
            name: budget.name,
          })}
          onClick={() =>
            setClosed({
              categoryId: budgetId(budget.category_id),
              name: budget.name,
              closed: !closed,
            })
          }
        >
          {t(closed ? 'dashboard.budgets.reopen' : 'dashboard.budgets.close')}
        </Button>
      )}
    </li>
  );
}
