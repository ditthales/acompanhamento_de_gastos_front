import { Button, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { IconPigMoney, IconPlus } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useArchiveGoal, useGoals, useUpdateGoal } from '../api';
import { GoalCard } from '../components/GoalCard';
import classes from '../components/Goals.module.css';
import { sortGoals } from '../lib/forecast';
import { goalFormParams } from '../lib/links';
import type { Goal } from '../types';

/** `/reservas` (FE-092): quanto há em cada reserva e quando o alvo chega. */
export function GoalsPage() {
  const query = useGoals();
  const update = useUpdateGoal();
  const archive = useArchiveGoal();
  const canEdit = useCan('editor');
  const [, setParams] = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);

  const goals = useMemo(() => sortGoals(query.data ?? []), [query.data]);
  const active = goals.filter((g) => g.archived_at === null);
  const shown = showArchived ? goals : active;
  const openNew = () => setParams((current) => goalFormParams(current));

  const onArchive = async (goal: Goal) => {
    try {
      await archive.mutateAsync(goal.id);
      toast.success(t('registry.archivedToast', { name: goal.name }));
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };

  const onRestore = async (goal: Goal) => {
    try {
      await update.mutateAsync({ id: goal.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: goal.name }));
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };

  let content;
  if (query.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('goals.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={52} width={200} />
        <Skeleton height={110} />
        <Skeleton height={110} />
      </Stack>
    );
  } else if (goals.length === 0) {
    content = (
      <EmptyState
        icon={<IconPigMoney size={30} stroke={1.5} />}
        title={t('goals.empty.title')}
        description={t('goals.empty.body')}
        action={canEdit ? { label: t('goals.create'), onClick: openNew } : undefined}
      />
    );
  } else {
    content = (
      <>
        <Group justify="space-between" align="flex-end" gap="md">
          <dl className={classes.total} data-testid="goals-total">
            <dt>{t('goals.total')}</dt>
            <dd>{formatMoney(active.reduce((sum, g) => sum + g.balance_cents, 0))}</dd>
          </dl>
          {active.length < goals.length && (
            <Switch
              label={t('goals.showArchived')}
              checked={showArchived}
              onChange={(event) => setShowArchived(event.currentTarget.checked)}
            />
          )}
        </Group>
        {shown.length === 0 ? (
          <Text c="dimmed" size="sm">
            {t('goals.allArchived')}
          </Text>
        ) : (
          <ul className={classes.list} aria-label={t('goals.title')}>
            {shown.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                canEdit={canEdit}
                onArchive={onArchive}
                onRestore={onRestore}
              />
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <Stack gap="lg" maw={760}>
      <Group justify="space-between" align="flex-start" gap="md">
        <Stack gap={4} style={{ flex: '1 1 320px' }}>
          <Title order={1} size="h2">
            {t('goals.title')}
          </Title>
          <Text c="dimmed" size="sm" maw={560}>
            {t('goals.description')}
          </Text>
        </Stack>
        {canEdit && goals.length > 0 && (
          <Button leftSection={<IconPlus size={18} aria-hidden="true" />} onClick={openNew}>
            {t('goals.create')}
          </Button>
        )}
      </Group>
      {content}
    </Stack>
  );
}
