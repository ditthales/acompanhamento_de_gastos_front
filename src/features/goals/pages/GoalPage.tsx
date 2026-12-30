import { Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCircleCheck,
  IconPencil,
  IconPlusMinus,
  IconSearch,
} from '@tabler/icons-react';
import { useParams, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { useCan } from '@/features/auth/guards';
import { BackLink } from '@/components/BackLink';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useGoal } from '../api';
import { GoalBar } from '../components/GoalBar';
import classes from '../components/Goals.module.css';
import { MovementList } from '../components/MovementList';
import { useGoalArchive } from '../hooks/useGoalArchive';
import { goalForecast, goalState } from '../lib/forecast';
import { goalFormParams, movementDialogParams, type MovementAction } from '../lib/links';
import type { Goal } from '../types';

/** Aporte mensal, saldo inicial e a data desejada, com o aporte que a API sugere para ela. */
function Facts({ goal }: { goal: Goal }) {
  const { monthly_contribution_cents: monthly, suggested_contribution_cents: suggested } = goal;
  let deadline = goal.target_date && formatMonth(goal.target_date);
  if (deadline && suggested === null) deadline += `, ${t('goals.detail.past')}`;
  else if (deadline && suggested && suggested > monthly) {
    deadline += `: ${t('goals.detail.suggested', { amount: formatMoney(suggested) })}`;
  }
  return (
    <dl className={classes.facts}>
      <div>
        <dt>{t('goals.detail.monthly')}</dt>
        <dd>{monthly > 0 ? formatMoney(monthly) : t('goals.detail.noMonthly')}</dd>
      </div>
      {goal.initial_balance_cents > 0 && (
        <div>
          <dt>{t('goals.detail.initial')}</dt>
          <dd>{formatMoney(goal.initial_balance_cents)}</dd>
        </div>
      )}
      {deadline && (
        <div>
          <dt>{t('goals.detail.targetDate')}</dt>
          <dd>{deadline}</dd>
        </div>
      )}
    </dl>
  );
}

/** `/reservas/:goalId` (FE-093): saldo, previsão e tudo o que entrou e saiu da reserva. */
export function GoalPage() {
  const { goalId } = useParams();
  const query = useGoal(goalId);
  const canEdit = useCan('editor');
  const archive = useGoalArchive();
  const [, setParams] = useSearchParams();
  const goal = query.data;

  // Excluído em outro aparelho: some daqui também. Outra falha mantém o que já está na tela.
  const notFound = isApiError(query.error) && query.error.status === 404;
  if (notFound || query.isLoadingError) {
    return (
      <Stack gap="lg">
        <BackLink to="/reservas">{t('goals.detail.back')}</BackLink>
        {notFound ? (
          <EmptyState
            icon={<IconSearch size={30} stroke={1.5} />}
            title={t('goals.detail.notFound')}
            description={t('goals.detail.notFoundBody')}
            headingOrder={2}
          />
        ) : (
          <Stack gap="sm" align="flex-start">
            <Text role="alert">
              {t('goals.detail.loadError')} {errorMessage(query.error)}
            </Text>
            <Button variant="default" onClick={() => void query.refetch()}>
              {t('actions.retry')}
            </Button>
          </Stack>
        )}
      </Stack>
    );
  }

  if (!goal) {
    return (
      <Stack gap="lg" maw={760} role="status" aria-label={t('app.loading')}>
        <Skeleton height={16} width={90} />
        <Skeleton height={36} width="50%" />
        <Skeleton height={110} />
        <Skeleton height={180} />
      </Stack>
    );
  }

  const archived = goal.archived_at !== null;
  const state = goalState(goal);
  const openMovement = (kind: MovementAction) =>
    setParams((current) => movementDialogParams(current, { goalId: goal.id, kind }));
  return (
    <Stack gap="xl" maw={760}>
      <Stack gap="sm">
        <BackLink to="/reservas">{t('goals.detail.back')}</BackLink>
        <Group justify="space-between" align="flex-start" gap="md">
          <Group gap="sm" align="center" style={{ flex: '1 1 280px' }}>
            {goal.color && (
              <span className={classes.dot} style={{ backgroundColor: goal.color }} aria-hidden />
            )}
            <Title order={1} size="h2" style={{ overflowWrap: 'anywhere' }}>
              {goal.name}
            </Title>
            {archived && (
              <Badge color="gray" variant="light" radius="sm" tt="none">
                {t('goals.archivedBadge')}
              </Badge>
            )}
          </Group>
          {canEdit && (
            <Group gap="xs">
              <Button
                variant="default"
                size="xs"
                leftSection={<IconPencil size={16} aria-hidden="true" />}
                onClick={() => setParams((current) => goalFormParams(current, goal.id))}
              >
                {t('goals.detail.edit')}
              </Button>
              <ArchiveAction
                labelled
                name={goal.name}
                archived={archived}
                onArchive={() => archive.onArchive(goal)}
                onRestore={() => archive.onRestore(goal)}
                message={t('goals.archiveBody')}
              />
            </Group>
          )}
        </Group>
      </Stack>

      <Stack gap="sm">
        <dl className={classes.total} data-testid="goal-balance">
          <dt>{t('goals.detail.balance')}</dt>
          <dd>
            {formatMoney(goal.balance_cents)}{' '}
            {goal.target_cents !== null && (
              <span className={classes.target}>
                {t('goals.ofTarget', { target: formatMoney(goal.target_cents) })}
              </span>
            )}
          </dd>
        </dl>
        <GoalBar goal={goal} />
        {(archived || state !== 'open') && (
          <span className={classes.forecast} data-state={state}>
            {state === 'reached' && <IconCircleCheck size={18} aria-hidden="true" />}
            {archived ? t('goals.archivedNote') : goalForecast(goal)}
          </span>
        )}
        <Facts goal={goal} />
        {canEdit && !archived && (
          <Group gap="xs">
            <Button
              leftSection={<IconArrowDownLeft size={18} aria-hidden="true" />}
              onClick={() => openMovement('deposit')}
            >
              {t('goals.movement.deposit')}
            </Button>
            <Button
              variant="default"
              leftSection={<IconArrowUpRight size={18} aria-hidden="true" />}
              disabled={goal.balance_cents <= 0}
              onClick={() => openMovement('withdrawal')}
            >
              {t('goals.movement.withdraw')}
            </Button>
            <Button
              variant="default"
              leftSection={<IconPlusMinus size={18} aria-hidden="true" />}
              onClick={() => openMovement('adjustment')}
            >
              {t('goals.adjust.action')}
            </Button>
          </Group>
        )}
        {goal.notes && (
          <Text size="sm" style={{ whiteSpace: 'pre-line' }}>
            {goal.notes}
          </Text>
        )}
      </Stack>

      <MovementList goalId={goal.id} />
    </Stack>
  );
}
