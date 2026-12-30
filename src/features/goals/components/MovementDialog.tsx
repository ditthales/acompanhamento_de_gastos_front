import { Button, Modal, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useSession } from '@/features/auth/session';
import { useRecentCycles } from '@/features/cycles/api';
import { useChecklist } from '@/features/dashboard/hooks/useChecklist';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { useGoal } from '../api';
import {
  MOVEMENT_DIALOG,
  movementAction,
  withoutGoalDialog,
  type MovementAction,
} from '../lib/links';
import { AdjustBalanceForm } from './AdjustBalanceForm';
import { MovementForm } from './MovementForm';

const TITLES = {
  deposit: 'goals.movement.depositTitle',
  withdrawal: 'goals.movement.withdrawalTitle',
  adjustment: 'goals.adjust.title',
} as const;

/** Montado no `Layout`: a página da reserva e o checklist abrem o mesmo diálogo pela URL. */
export function MovementDialog() {
  const [params, setParams] = useSearchParams();
  const goalId = params.get('dialog') === MOVEMENT_DIALOG ? params.get('goal') : null;
  const kind = movementAction(params);
  const small = useMediaQuery('(max-width: 40em)');
  const goal = useGoal(goalId).data;
  const close = () => setParams(withoutGoalDialog, { replace: true });

  return (
    <Modal
      opened={goalId !== null}
      onClose={close}
      title={goal ? t(TITLES[kind], { name: goal.name }) : t('goals.title')}
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {goalId !== null && (
        <Content
          key={`${goalId}-${kind}`}
          goalId={goalId}
          kind={kind}
          cycleId={params.get('cycle')}
          onClose={close}
        />
      )}
    </Modal>
  );
}

/**
 * Espera o que preenche o formulário: a reserva e, para aportar, o que falta do planejado no ciclo
 * (o do checklist que abriu o diálogo ou o que contém hoje).
 */
function Content({
  goalId,
  kind,
  cycleId,
  onClose,
}: {
  goalId: string;
  kind: MovementAction;
  cycleId: string | null;
  onClose: () => void;
}) {
  const { user } = useSession();
  // Fixo enquanto o formulário está aberto: a virada do dia não o recomeça.
  const [today] = useState(() => todayIn(user?.timezone));
  const goal = useGoal(goalId);
  const cycles = useRecentCycles();
  const planCycle =
    cycleId ?? cycles.data?.find((c) => c.start_date <= today && today <= c.end_date)?.id;
  const checklist = useChecklist(planCycle ?? '', {
    enabled: kind === 'deposit' && planCycle !== undefined,
  });

  if (goal.isLoadingError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('goals.detail.loadError')} {errorMessage(goal.error)}
        </Text>
        <Button variant="default" onClick={() => void goal.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!goal.data || cycles.isLoading || checklist.isLoading) {
    return (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  }

  if (kind === 'adjustment') return <AdjustBalanceForm goal={goal.data} onClose={onClose} />;

  const planned = checklist.data?.expenses.find(
    (i) => i.item_kind === 'goal_contribution' && i.item_id === goalId,
  );
  return (
    <MovementForm
      goal={goal.data}
      kind={kind}
      cycleId={cycleId}
      cycles={cycles.data ?? []}
      today={today}
      suggestedCents={planned?.pending_cents || null}
      onClose={onClose}
    />
  );
}
