import { Button, Skeleton, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { MovementMonths } from '@/features/prepaid/components/MovementList';
import classes from '@/features/prepaid/components/Prepaid.module.css';
import { sharedPrepaidStatus } from '@/features/prepaid/lib/status';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useSharedPrepaid, useSharedPrepaidMovements } from '../hooks/useSharedPrepaid';
import type { SharedPrepaidCard } from '../types';

/**
 * "Cartões compartilhados com você" (FE-167): só leitura, fora do total da dívida. Sem cartão nenhum, o
 * bloco não existe. Uma falha fica aqui, e não esconde a conta.
 */
export function SharedPrepaidCards({ personId }: { personId: string }) {
  const query = useSharedPrepaid(personId);
  const titleId = useId();
  if (query.isLoadingError) {
    return (
      <Stack gap="xs" align="flex-start">
        <Text role="alert" size="sm">
          {t('debts.prepaid.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!query.data?.length) return null;
  return (
    <Stack component="section" gap="sm" aria-labelledby={titleId}>
      <Stack gap={2}>
        <Title order={2} size="h4" id={titleId}>
          {t('debts.prepaid.title')}
        </Title>
        <Text size="sm" c="dimmed">
          {t('debts.prepaid.description')}
        </Text>
      </Stack>
      <ul className={classes.list} aria-labelledby={titleId}>
        {query.data.map((card) => (
          <SharedCard key={card.id} personId={personId} card={card} />
        ))}
      </ul>
    </Stack>
  );
}

function SharedCard({ personId, card }: { personId: string; card: SharedPrepaidCard }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const status = sharedPrepaidStatus(card);
  // Só `span`: com os lançamentos liberados, isto fica dentro de um botão.
  const face = (
    <span className={classes.body}>
      <span className={classes.name}>
        <span
          className={classes.plastic}
          style={card.color ? { backgroundColor: card.color } : undefined}
          aria-hidden
        />
        <span>{card.name}</span>
      </span>{' '}
      <strong className={classes.balance}>{formatMoney(card.balance_cents)}</strong>{' '}
      {status && <span className={classes.status}>{status}</span>}
    </span>
  );
  if (!card.show_movements) return <li className={classes.shared}>{face}</li>;
  return (
    <li>
      <UnstyledButton
        className={classes.shared}
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={() => setOpen(!open)}
      >
        {face}
        <IconChevronDown
          className={classes.chevron}
          data-open={open || undefined}
          size={18}
          aria-hidden="true"
        />
      </UnstyledButton>
      {open && (
        <div id={detailId} className={classes.sharedDetail}>
          <SharedMovements personId={personId} cardId={card.id} />
        </div>
      )}
    </li>
  );
}

function SharedMovements({ personId, cardId }: { personId: string; cardId: string }) {
  const query = useSharedPrepaidMovements(personId, cardId);
  if (query.isLoadingError) {
    return (
      <Stack gap="xs" align="flex-start">
        <Text role="alert" size="sm">
          {t('prepaid.movements.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!query.data) return <Skeleton height={56} role="status" aria-label={t('app.loading')} />;
  return (
    <Stack gap="md">
      <MovementMonths movements={query.data} />
      {query.hasNextPage && (
        <Button
          variant="default"
          size="xs"
          style={{ alignSelf: 'center' }}
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('prepaid.movements.more')}
        </Button>
      )}
    </Stack>
  );
}
