import { Anchor, Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconArrowLeft, IconHistory } from '@tabler/icons-react';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { keys } from '@/api/keys';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import { useMembers } from '@/features/members/api';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { useAuditLog, useRegisterNames } from '../api';
import classes from '../components/Audit.module.css';
import { AuditEvent } from '../components/AuditEvent';
import { AuditFilters } from '../components/AuditFilters';
import {
  activeAuditFilters,
  clearAuditFilters,
  invalidAuditPeriod,
  readAuditFilters,
  writeAuditFilter,
} from '../lib/audit-filters';
import { cycleLabelsIn, describeChange } from '../lib/describe-change';
import { dayTitle, eventKey, groupByDay, mergeEvents, timeOf } from '../lib/group-by-day';
import type { AuditLog } from '../types';

/**
 * Histórico de alterações (`/configuracoes/historico`, FE-130): o que mudou, quando, por quem e o valor
 * de antes. Só o dono do espaço vê, e só para consulta. Com `?row_id=`, o de um item.
 */
export function AuditPage() {
  if (useCan('owner', { evenArchived: true })) return <OwnerPage />;
  return (
    <Page title={t('audit.title')}>
      <Text>{t('audit.forbidden')}</Text>
    </Page>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Stack gap="md" className={classes.page}>
      <Stack gap="xs">
        <Anchor component={Link} to="/configuracoes" size="sm" className={classes.back}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('audit.back')}
        </Anchor>
        <Title order={1} size="h2">
          {title}
        </Title>
      </Stack>
      {children}
    </Stack>
  );
}

/**
 * Quem está usando, os outros membros (FE-141) e quem já apareceu em alguma página do histórico, mesmo que
 * tenha saído. Vem do cache, e não só da lista na tela: filtrar por uma pessoa não pode tirar as outras das
 * opções.
 */
function useKnownUsers() {
  const { user, workspaceId } = useSession();
  const qc = useQueryClient();
  const members = useMembers().data?.items ?? [];
  const users = new Map<string, string>();
  if (user) users.set(user.id, user.display_name);
  for (const member of members) users.set(member.user_id, member.name);
  for (const [, data] of qc.getQueriesData<InfiniteData<AuditLog>>({
    queryKey: keys.auditLog(workspaceId ?? '', {}).slice(0, 3),
  })) {
    for (const { user: author } of mergeEvents(data?.pages)) {
      if (author && !users.has(author.id)) {
        users.set(author.id, author.name ?? t('audit.deletedUser'));
      }
    }
  }
  return [...users].map(([id, name]) => ({ id, name }));
}

function OwnerPage() {
  const [params, setParams] = useSearchParams();
  const timeZone = useSession().user?.timezone;
  const filters = readAuditFilters(params);
  const log = useAuditLog(filters);
  const { names, ready } = useRegisterNames();
  const users = useKnownUsers();

  const events = mergeEvents(log.data?.pages);
  const deletedCycles = cycleLabelsIn(events);
  const context = {
    timeZone,
    names: { ...names, cycle: (id: string) => names.cycle(id) ?? deletedCycles.get(id) },
  };
  const dropFilters = () => setParams(clearAuditFilters, { replace: true });
  const filtered = activeAuditFilters(filters) > 0;

  let content;
  if (invalidAuditPeriod(filters)) {
    content = null;
  } else if (log.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('audit.loadError')} {errorMessage(log.error)}
        </Text>
        <Button variant="default" onClick={() => void log.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!log.data || !ready) {
    content = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={180} />
        <Skeleton height={120} />
      </Stack>
    );
  } else if (events.length === 0) {
    const kind = filtered ? 'emptyFiltered' : filters.row_id ? 'emptyItem' : 'empty';
    content = (
      <EmptyState
        icon={<IconHistory size={30} stroke={1.5} />}
        title={t(`audit.${kind}Title`)}
        description={t(`audit.${kind}Hint`)}
        action={
          filtered ? { label: t('transactions.filters.clear'), onClick: dropFilters } : undefined
        }
      />
    );
  } else {
    const today = todayIn(timeZone);
    content = (
      <Stack
        gap="md"
        className={classes.days}
        data-stale={log.isPlaceholderData || undefined}
        aria-busy={log.isPlaceholderData}
      >
        {groupByDay(events, timeZone).map(({ day, items }) => (
          <section key={day} className={classes.day} aria-labelledby={`day-${day}`}>
            <h2 id={`day-${day}`} className={classes.dayName}>
              {dayTitle(day, today)}
            </h2>
            <ol className={classes.events}>
              {items.map((event) => (
                <AuditEvent
                  key={eventKey(event)}
                  event={describeChange(event, context)}
                  at={{ iso: event.at, time: timeOf(event.at, timeZone) }}
                />
              ))}
            </ol>
          </section>
        ))}
        {log.hasNextPage && (
          <Button
            variant="default"
            className={classes.loadMore}
            loading={log.isFetchingNextPage}
            onClick={() => void log.fetchNextPage()}
          >
            {t('transactions.list.loadMore')}
          </Button>
        )}
      </Stack>
    );
  }

  // O nome é o que o item tinha na última alteração: continua certo depois de excluído.
  const itemName = filters.row_id
    ? events[0]?.changes.map((c) => c.item.description ?? c.item.name).find(Boolean)
    : undefined;

  return (
    <Page
      title={
        typeof itemName === 'string' ? t('audit.itemTitle', { name: itemName }) : t('audit.title')
      }
    >
      {filters.row_id ? (
        <Anchor component={Link} to="/configuracoes/historico" size="sm">
          {t('audit.all')}
        </Anchor>
      ) : (
        <Text c="dimmed">{t('audit.intro')}</Text>
      )}
      <AuditFilters
        filters={filters}
        users={users}
        onChange={(key, value) =>
          setParams((current) => writeAuditFilter(current, key, value), { replace: true })
        }
        onClear={dropFilters}
      />
      {content}
    </Page>
  );
}
