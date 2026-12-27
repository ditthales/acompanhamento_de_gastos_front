import { Button, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { IconPlus, IconWallet } from '@tabler/icons-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { usePrepaidCards } from '../api';
import classes from '../components/Prepaid.module.css';
import { PrepaidCardItem } from '../components/PrepaidCardItem';
import { usePrepaidArchive } from '../hooks/usePrepaidArchive';
import { prepaidFormParams } from '../lib/links';

/**
 * `/pre-pagos` (FE-165): quanto resta em cada vale. Sem soma de todos, porque um vale não paga a conta do
 * outro, e fora dos números do ciclo.
 */
export function PrepaidCardsPage() {
  const query = usePrepaidCards();
  const { onArchive, onRestore } = usePrepaidArchive();
  const canEdit = useCan('editor');
  const [, setParams] = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);

  const cards = query.data ?? [];
  const active = cards.filter((c) => c.archived_at === null);
  // Os arquivados ficam no fim, e não no meio dos que estão em uso.
  const shown = showArchived ? [...active, ...cards.filter((c) => c.archived_at !== null)] : active;
  const openNew = () => setParams((current) => prepaidFormParams(current));

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('prepaid.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={110} />
        <Skeleton height={110} />
      </Stack>
    );
  } else if (cards.length === 0) {
    content = (
      <EmptyState
        icon={<IconWallet size={30} stroke={1.5} />}
        title={t('prepaid.empty.title')}
        description={t('prepaid.empty.body')}
        action={canEdit ? { label: t('prepaid.create'), onClick: openNew } : undefined}
      />
    );
  } else {
    content = (
      <>
        {active.length < cards.length && (
          <Switch
            label={t('registry.showArchived')}
            checked={showArchived}
            onChange={(event) => setShowArchived(event.currentTarget.checked)}
          />
        )}
        {shown.length === 0 ? (
          <Text c="dimmed" size="sm">
            {t('prepaid.allArchived')}
          </Text>
        ) : (
          <ul className={classes.list} aria-label={t('prepaid.title')}>
            {shown.map((card) => (
              <PrepaidCardItem
                key={card.id}
                card={card}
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
            {t('prepaid.title')}
          </Title>
          <Text c="dimmed" size="sm" maw={560}>
            {t('prepaid.description')}
          </Text>
        </Stack>
        {canEdit && cards.length > 0 && (
          <Button leftSection={<IconPlus size={18} aria-hidden="true" />} onClick={openNew}>
            {t('prepaid.create')}
          </Button>
        )}
      </Group>
      {content}
    </Stack>
  );
}
