import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { t } from '@/i18n/pt-BR';
import { useGoal } from '../api';
import { EDIT_GOAL_DIALOG, NEW_GOAL_DIALOG, withoutGoalDialog } from '../lib/links';
import { GoalForm } from './GoalForm';

/** Montado no `Layout`: a lista e a página da reserva abrem o mesmo formulário pela URL. */
export function GoalFormPanel() {
  const [params, setParams] = useSearchParams();
  const dialog = params.get('dialog');
  const goalId = dialog === EDIT_GOAL_DIALOG ? params.get('goal') : null;
  const opened = dialog === NEW_GOAL_DIALOG || goalId !== null;
  const query = useGoal(goalId);
  const goal = query.data;
  const close = () => setParams(withoutGoalDialog, { replace: true });

  let content;
  if (!opened) content = null;
  else if (!goalId) content = <GoalForm key="new" goal={null} onDone={close} />;
  else if (goal) content = <GoalForm key={goal.id} goal={goal} onDone={close} />;
  else if (query.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('goals.detail.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  }

  return (
    <SidePanelForm
      inUrl
      opened={opened}
      onClose={close}
      title={goal ? t('goals.form.editTitle', { name: goal.name }) : t('goals.form.newTitle')}
    >
      {content}
    </SidePanelForm>
  );
}
