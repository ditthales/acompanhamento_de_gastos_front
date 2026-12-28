import { Alert, Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconPencil, IconSearch } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { BackLink } from '@/components/BackLink';
import { EmptyState } from '@/components/EmptyState';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { usePrepaidCard } from '../api';
import { CardSharing } from '../components/CardSharing';
import { MovementList } from '../components/MovementList';
import classes from '../components/Prepaid.module.css';
import { usePrepaidArchive } from '../hooks/usePrepaidArchive';
import { prepaidActionParams, prepaidFormParams, type PrepaidAction } from '../lib/links';
import { prepaidStatus } from '../lib/status';
import type { PrepaidCard } from '../types';

function Facts({ card }: { card: PrepaidCard }) {
  return (
    <dl className={classes.facts}>
      {card.last_checked_on && (
        <div>
          <dt>{t('prepaid.detail.checked')}</dt>
          <dd>{formatDate(card.last_checked_on)}</dd>
        </div>
      )}
      <div>
        <dt>{t('prepaid.detail.topup')}</dt>
        <dd>
          {card.topup_cents === null || card.topup_day === null
            ? t('prepaid.detail.noTopup')
            : t('prepaid.detail.topupOn', {
                amount: formatMoney(card.topup_cents),
                day: card.topup_day,
              })}
        </dd>
      </div>
    </dl>
  );
}

/** `/pre-pagos/:cardId` (FE-166): quanto resta, as três ações e tudo o que entrou e saiu. */
export function PrepaidCardPage() {
  const { cardId } = useParams();
  const query = usePrepaidCard(cardId);
  const canEdit = useCan('editor');
  const isOwner = useCan('owner');
  const archive = usePrepaidArchive();
  const [, setParams] = useSearchParams();
  const card = query.data;

  // Sumiu do servidor: some daqui também. Outra falha mantém o que já está na tela.
  const notFound = isApiError(query.error) && query.error.status === 404;
  if (notFound || query.isLoadingError) {
    return (
      <Stack gap="lg">
        <BackLink to="/pre-pagos">{t('prepaid.title')}</BackLink>
        {notFound ? (
          <EmptyState
            icon={<IconSearch size={30} stroke={1.5} />}
            title={t('prepaid.detail.notFound')}
            description={t('prepaid.detail.notFoundBody')}
            headingOrder={2}
          />
        ) : (
          <Stack gap="sm" align="flex-start">
            <Text role="alert">
              {t('prepaid.loadOneError')} {errorMessage(query.error)}
            </Text>
            <Button variant="default" onClick={() => void query.refetch()}>
              {t('actions.retry')}
            </Button>
          </Stack>
        )}
      </Stack>
    );
  }

  if (!card) {
    return (
      <Stack gap="lg" maw={760} role="status" aria-label={t('app.loading')}>
        <Skeleton height={16} width={90} />
        <Skeleton height={36} width="50%" />
        <Skeleton height={90} />
        <Skeleton height={180} />
      </Stack>
    );
  }

  const archived = card.archived_at !== null;
  const acts = canEdit && !archived;
  const overdue = acts && card.overdue_topup_on !== null;
  const status = prepaidStatus(card);
  const action = (name: PrepaidAction, label: ReactNode, primary = false) => (
    <Button
      variant={primary ? 'filled' : 'default'}
      onClick={() => setParams((current) => prepaidActionParams(current, name, card.id))}
    >
      {label}
    </Button>
  );
  const check = action('conferir-saldo', t('prepaid.check.action'));

  return (
    <Stack gap="xl" maw={760}>
      <Stack gap="sm">
        <BackLink to="/pre-pagos">{t('prepaid.title')}</BackLink>
        <Group justify="space-between" align="flex-start" gap="md">
          <Group gap="sm" align="center" wrap="nowrap" style={{ flex: '1 1 280px' }}>
            <span
              className={classes.plastic}
              style={{ marginTop: 0, backgroundColor: card.color ?? undefined }}
              aria-hidden
            />
            <Title order={1} size="h2" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
              {card.name}
            </Title>
            {archived && (
              <Badge color="gray" variant="light" radius="sm" tt="none" flex="none">
                {t('registry.archived')}
              </Badge>
            )}
          </Group>
          {canEdit && (
            <Group gap="xs">
              {!archived && (
                <Button
                  variant="default"
                  size="xs"
                  leftSection={<IconPencil size={16} aria-hidden="true" />}
                  onClick={() => setParams((current) => prepaidFormParams(current, card.id))}
                >
                  {t('prepaid.edit')}
                </Button>
              )}
              <ArchiveAction
                labelled
                name={card.name}
                archived={archived}
                onArchive={() => archive.onArchive(card)}
                onRestore={() => archive.onRestore(card)}
                message={t('prepaid.archiveBody')}
              />
            </Group>
          )}
        </Group>
      </Stack>

      <Stack gap="md">
        <div data-testid="prepaid-balance">
          <Text size="sm" c="dimmed">
            {t('prepaid.detail.balance')}
          </Text>
          <strong className={classes.total}>{formatMoney(card.balance_cents)}</strong>
          {/* Com o bloco da recarga atrasada, a linha diria a mesma coisa duas vezes. */}
          {status && !overdue && (
            <div className={classes.status} data-tone={status.tone}>
              {status.text}
            </div>
          )}
        </div>
        {acts && (
          <Group gap="xs">
            {action('gastei', t('prepaid.movement.spendAction'), true)}
            {!overdue && action('recarga', t('prepaid.movement.topup'))}
            {!overdue && check}
          </Group>
        )}
        {overdue && status && (
          <Alert
            color="orange"
            variant="outline"
            title={
              // O laranja do contorno é claro demais para texto no tema claro.
              <span className={classes.status} data-tone="attention">
                {status.text}
              </span>
            }
          >
            <Stack gap="sm">
              <Text size="sm">{t('prepaid.detail.overdueHint')}</Text>
              <Group gap="xs">
                {action('recarga', t('prepaid.movement.registerTopup'))}
                {check}
              </Group>
            </Stack>
          </Alert>
        )}
        <Facts card={card} />
      </Stack>

      {isOwner && !archived && <CardSharing card={card} />}

      <MovementList card={card} canEdit={acts} />
    </Stack>
  );
}
