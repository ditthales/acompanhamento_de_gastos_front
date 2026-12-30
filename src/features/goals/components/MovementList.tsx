import { ActionIcon, Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconArrowDownLeft, IconArrowUpRight, IconPlusMinus, IconTrash } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { useRecentCycles } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useDeleteGoalMovement, useGoalMovements } from '../api';
import type { GoalMovement } from '../types';
import classes from './MovementList.module.css';

const deleteErrors: ErrorMessageOverrides = {
  issues: { insufficient_goal_balance: t('goals.errors.insufficient_goal_balance') },
};

const KINDS = {
  deposit: {
    icon: IconArrowDownLeft,
    label: 'goals.movements.deposit',
    deleteTitle: 'goals.movements.deleteDepositTitle',
    deleted: 'goals.movements.deletedDeposit',
  },
  withdrawal: {
    icon: IconArrowUpRight,
    label: 'goals.movements.withdrawal',
    deleteTitle: 'goals.movements.deleteWithdrawalTitle',
    deleted: 'goals.movements.deletedWithdrawal',
  },
  adjustment: {
    icon: IconPlusMinus,
    label: 'goals.movements.adjustment',
    deleteTitle: 'goals.movements.deleteAdjustmentTitle',
    deleted: 'goals.movements.deletedAdjustment',
  },
} as const;

const kindOf = (m: GoalMovement) => {
  if (m.kind === 'adjustment') return KINDS.adjustment;
  return m.amount_cents > 0 ? KINDS.deposit : KINDS.withdrawal;
};

/**
 * O que entrou e saiu da reserva (FE-093), do mais novo para o mais antigo. Excluir só aparece em
 * ciclo que ainda aceita escrita; um ciclo fora dos 24 recentes conta como fechado. O ajuste não tem
 * ciclo e pode sempre sair.
 */
export function MovementList({ goalId }: { goalId: string }) {
  const query = useGoalMovements(goalId);
  const cycles = useRecentCycles().data;
  const remove = useDeleteGoalMovement();
  const canEdit = useCan('editor');
  const [deleting, setDeleting] = useState<GoalMovement | null>(null);
  const titleId = useId();
  const cycleOf = (m: GoalMovement) => cycles?.find((c) => c.id === m.cycle_id);

  const onDelete = (movement: GoalMovement) =>
    remove.mutate(movement.id, {
      onSuccess: () => toast.success(t(kindOf(movement).deleted)),
      onError: (error) => toast.error(errorMessage(error, deleteErrors)),
      onSettled: () => setDeleting(null),
    });

  let content;
  if (query.data) {
    content =
      query.data.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t('goals.movements.empty')}
        </Text>
      ) : (
        <ul className={classes.list} aria-labelledby={titleId}>
          {query.data.map((movement) => {
            const cycle = cycleOf(movement);
            const { icon: Icon, label } = kindOf(movement);
            const kind = t(label);
            const removable = cycle ? cycle.status !== 'closed' : movement.kind === 'adjustment';
            const date = formatDate(movement.occurred_on);
            return (
              <li key={movement.id} className={classes.item}>
                <span className={classes.kind}>
                  <Icon size={18} stroke={1.6} aria-hidden="true" />
                  {kind}
                </span>
                <span className={classes.when}>
                  {[date, cycle?.label].filter(Boolean).join(' · ')}
                </span>
                <span
                  className={classes.amount}
                  data-deposit={movement.amount_cents > 0 || undefined}
                >
                  {formatMoney(movement.amount_cents, { sign: 'always' })}
                </span>
                <span className={classes.action}>
                  {canEdit && removable && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={t('goals.movements.delete', { kind: kind.toLowerCase(), date })}
                      onClick={() => setDeleting(movement)}
                    >
                      <IconTrash size={18} aria-hidden="true" />
                    </ActionIcon>
                  )}
                </span>
                {movement.notes && <span className={classes.notes}>{movement.notes}</span>}
              </li>
            );
          })}
        </ul>
      );
  } else if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('goals.movements.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={48} />
        <Skeleton height={48} />
      </Stack>
    );
  }

  return (
    <Stack component="section" gap="sm" aria-labelledby={titleId}>
      <Title order={2} size="h4" id={titleId}>
        {t('goals.movements.title')}
      </Title>
      {content}
      {query.hasNextPage && (
        <Button
          variant="default"
          style={{ alignSelf: 'center' }}
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('goals.movements.more')}
        </Button>
      )}
      <ConfirmDialog
        opened={deleting !== null}
        title={t((deleting ? kindOf(deleting) : KINDS.deposit).deleteTitle)}
        message={
          deleting
            ? t(
                deleting.cycle_id
                  ? 'goals.movements.deleteBody'
                  : 'goals.movements.deleteAdjustmentBody',
                {
                  amount: formatMoney(Math.abs(deleting.amount_cents)),
                  date: formatDate(deleting.occurred_on),
                },
              )
            : ''
        }
        confirmLabel={t('goals.movements.deleteConfirm')}
        loading={remove.isPending}
        onConfirm={() => deleting && onDelete(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </Stack>
  );
}
