import { Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconEyeOff, IconReceipt } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { linkedCycles } from '@/features/people/balance';
import classes from '@/features/people/components/CycleBalance.module.css';
import { BackLink } from '@/components/BackLink';
import { t } from '@/i18n/pt-BR';
import { cycleBadge } from '@/lib/dates';
import { DebtCycleRow } from '../components/DebtCycleRow';
import { DebtTotal } from '../components/DebtPhrase';
import { SharedPrepaidCards } from '../components/SharedPrepaidCards';
import { useDebt, useDebts } from '../hooks/useDebts';

/** `/o-que-devo/:personId` (FE-143): a conta com uma pessoa, aberta da lista. */
export function DebtPage() {
  const { personId = '' } = useParams();
  const several = (useDebts().data?.length ?? 0) > 1;
  return (
    <DebtView
      key={personId}
      personId={personId}
      back={several && <BackLink to="/o-que-devo">{t('debts.title')}</BackLink>}
    />
  );
}

/** Quanto, de quê e o que já foi pago, ciclo a ciclo. Só leitura. */
export function DebtView({ personId, back }: { personId: string; back?: ReactNode }) {
  const query = useDebt(personId);
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NoDebts />;
    if (!query.data) return <DebtsError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <DebtsLoading />;

  const { owner_name: owner, workspace_name, total_balance_cents, cycles } = query.data;
  const openCycle = cycles.find((c) => c.status === 'open');
  const startsOpen = openCycle ?? cycles[0];
  return (
    <Stack gap="xl">
      <Stack gap="sm">
        {back}
        <Stack gap={0}>
          <Title order={1} size="h2">
            {t('debts.with', { owner })}
          </Title>
          <Text size="sm" c="dimmed">
            {t('debts.workspace', { workspace: workspace_name })}
          </Text>
        </Stack>
        <DebtTotal owner={owner} cents={total_balance_cents} />
        <Text size="sm" c="dimmed">
          {t('debts.readOnly', { owner })}
        </Text>
      </Stack>
      <SharedPrepaidCards personId={personId} />
      {cycles.length === 0 ? (
        <EmptyState
          icon={<IconReceipt size={30} stroke={1.5} />}
          title={t('debts.emptyCycles.title')}
          description={t('debts.emptyCycles.body', { owner })}
        />
      ) : (
        <ul className={classes.list} aria-label={t('debts.cyclesLabel')}>
          {cycles.map((cycle) => (
            <DebtCycleRow
              key={cycle.cycle_id}
              personId={personId}
              owner={owner}
              cycle={cycle}
              badge={cycleBadge(cycle, openCycle)}
              linked={linkedCycles(cycles, cycle.cycle_id)}
              startsOpen={cycle === startsOpen}
            />
          ))}
        </ul>
      )}
    </Stack>
  );
}

/** Nenhuma conta: nunca houve, ou o acesso acabou. A API não diz qual dos dois. */
export function NoDebts() {
  return (
    <EmptyState
      icon={<IconEyeOff size={30} stroke={1.5} />}
      title={t('debts.none.title')}
      description={t('debts.none.body')}
      headingOrder={2}
      action={
        <Button component={Link} to="/" variant="default">
          {t('debts.none.home')}
        </Button>
      }
    />
  );
}

export function DebtsLoading() {
  return (
    <Stack gap="lg" role="status" aria-label={t('app.loading')}>
      <Skeleton height={36} width="40%" />
      <Skeleton height={44} width="60%" />
      <Skeleton height={66} />
      <Skeleton height={66} />
    </Stack>
  );
}

export function DebtsError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Stack gap="sm" align="flex-start">
      <Text role="alert">
        {t('debts.loadError')} {errorMessage(error)}
      </Text>
      <Button variant="default" onClick={onRetry}>
        {t('actions.retry')}
      </Button>
    </Stack>
  );
}
