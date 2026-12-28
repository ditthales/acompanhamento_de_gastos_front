import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { t } from '@/i18n/pt-BR';
import { usePrepaidCard } from '../api';
import { EDIT_PREPAID_DIALOG, NEW_PREPAID_DIALOG, withoutPrepaidDialog } from '../lib/links';
import { PrepaidForm } from './PrepaidForm';

/** Montado no `Layout`: as telas de pré-pagos abrem o mesmo formulário pela URL. */
export function PrepaidFormPanel() {
  const [params, setParams] = useSearchParams();
  const dialog = params.get('dialog');
  const cardId = dialog === EDIT_PREPAID_DIALOG ? params.get('card') : null;
  const opened = dialog === NEW_PREPAID_DIALOG || cardId !== null;
  const query = usePrepaidCard(cardId);
  const card = query.data;
  const close = () => setParams(withoutPrepaidDialog, { replace: true });

  let content;
  if (!opened) content = null;
  else if (!cardId) content = <PrepaidForm key="new" card={null} onDone={close} />;
  else if (card) content = <PrepaidForm key={card.id} card={card} onDone={close} />;
  else if (query.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('prepaid.loadOneError')} {errorMessage(query.error)}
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
      title={card ? t('prepaid.form.editTitle', { name: card.name }) : t('prepaid.form.newTitle')}
    >
      {content}
    </SidePanelForm>
  );
}
