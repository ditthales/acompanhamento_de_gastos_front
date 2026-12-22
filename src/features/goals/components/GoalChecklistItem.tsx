import { ActionIcon, Anchor, Checkbox, Menu } from '@mantine/core';
import { IconCalendarOff, IconDots, IconPigMoney } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import classes from '@/features/dashboard/components/Checklist.module.css';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import {
  useFulfillPlan,
  useSkipContribution,
  type ContributionItem,
  type WithdrawalItem,
} from '../hooks/useGoalMovement';
import { goalPath, movementDialogParams } from '../lib/links';

export interface GoalChecklistItemProps {
  item: ContributionItem | WithdrawalItem;
  cycleId: string;
  /** Pode marcar (editor e ciclo não fechado). */
  canSettle: boolean;
}

/**
 * Uma reserva no checklist (FE-094). O aporte do mês é uma despesa: a caixa aporta o que falta, e o
 * menu guarda outro valor ou pula o ciclo. A retirada é uma receita já recebida. Feito não desmarca
 * aqui: o nome leva ao histórico, onde o movimento se exclui.
 */
export function GoalChecklistItem({ item, cycleId, canSettle }: GoalChecklistItemProps) {
  const [, setParams] = useSearchParams();
  const fulfill = useFulfillPlan(cycleId);
  const skip = useSkipContribution(cycleId);
  const contribution = item.item_kind === 'goal_contribution' ? item : null;
  const pending = contribution !== null && !item.is_settled;
  const partial = pending && contribution.deposited_cents > 0;

  return (
    <li className={classes.item} data-settled={item.is_settled || undefined}>
      <Checkbox
        checked={item.is_settled}
        indeterminate={partial}
        aria-checked={partial ? 'mixed' : undefined}
        disabled={!canSettle || !pending}
        aria-label={t(contribution ? 'goals.checklist.mark' : 'goals.checklist.withdrawn', {
          name: item.label,
        })}
        onChange={() => {
          if (contribution) fulfill.mutate(contribution);
        }}
      />
      <span className={classes.body}>
        <Anchor
          component={Link}
          to={goalPath(item.item_id)}
          className={classes.name}
          c={item.is_settled ? 'dimmed' : 'inherit'}
        >
          {t(contribution ? 'goals.checklist.contribution' : 'goals.checklist.withdrawal', {
            name: item.label,
          })}
        </Anchor>
        {partial && (
          <span className={classes.meta}>
            {t('goals.checklist.partial', {
              deposited: formatMoney(contribution.deposited_cents),
              planned: formatMoney(contribution.planned_cents),
            })}
          </span>
        )}
      </span>
      {partial ? (
        <span className={classes.amount}>
          {t('dashboard.checklist.missing', { value: formatMoney(item.pending_cents) })}
        </span>
      ) : (
        <span className={classes.amount}>{formatMoney(item.amount_cents)}</span>
      )}
      {contribution && pending && canSettle ? (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={t('goals.checklist.options', { name: item.label })}
            >
              <IconDots size={16} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconPigMoney size={16} aria-hidden="true" />}
              onClick={() =>
                setParams((current) =>
                  movementDialogParams(current, {
                    goalId: item.item_id,
                    kind: 'deposit',
                    cycleId,
                  }),
                )
              }
            >
              {t('goals.checklist.other')}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconCalendarOff size={16} aria-hidden="true" />}
              onClick={() => skip.mutate(contribution)}
            >
              {t('goals.checklist.skip')}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      ) : (
        <span className={classes.spacer} aria-hidden="true" />
      )}
    </li>
  );
}
