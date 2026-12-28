import { Button, Modal, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { usePrepaidCard } from '../api';
import { PREPAID_ACTIONS, withoutPrepaidDialog, type PrepaidAction } from '../lib/links';
import { CheckBalanceForm } from './CheckBalanceForm';
import { PrepaidMovementForm } from './PrepaidMovementForm';

const TITLES = {
  gastei: 'prepaid.movement.spendTitle',
  recarga: 'prepaid.movement.topupTitle',
  'conferir-saldo': 'prepaid.check.title',
} as const;

/** Montado no `Layout`: a lista e a página do cartão abrem o mesmo diálogo pela URL (FE-166). */
export function PrepaidActionDialog() {
  const [params, setParams] = useSearchParams();
  const action = PREPAID_ACTIONS.find((a) => a === params.get('dialog'));
  const cardId = action ? params.get('card') : null;
  const small = useMediaQuery('(max-width: 40em)');
  const card = usePrepaidCard(cardId).data;
  const close = () => setParams(withoutPrepaidDialog, { replace: true });

  return (
    <Modal
      opened={action !== undefined && cardId !== null}
      onClose={close}
      title={action && card ? t(TITLES[action], { name: card.name }) : t('prepaid.title')}
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {action && cardId !== null && (
        <Content key={`${cardId}-${action}`} cardId={cardId} action={action} onClose={close} />
      )}
    </Modal>
  );
}

function Content({
  cardId,
  action,
  onClose,
}: {
  cardId: string;
  action: PrepaidAction;
  onClose: () => void;
}) {
  const { user } = useSession();
  // Fixo enquanto o formulário está aberto: a virada do dia não o recomeça.
  const [today] = useState(() => todayIn(user?.timezone));
  const query = usePrepaidCard(cardId);

  if (query.isLoadingError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('prepaid.loadOneError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!query.data) {
    return (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  }
  if (action === 'conferir-saldo') return <CheckBalanceForm card={query.data} onClose={onClose} />;
  return (
    <PrepaidMovementForm
      card={query.data}
      kind={action === 'recarga' ? 'topup' : 'spend'}
      today={today}
      onClose={onClose}
    />
  );
}
