import { Badge, Button, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { IconCash, IconReceipt, IconSearch, IconUser } from '@tabler/icons-react';
import { useParams, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { useCycle } from '@/features/cycles/api';
import { settlementDialogParams } from '@/features/settlements/components/SettlementDialog';
import { useWorkspace } from '@/features/workspace/api';
import { BackLink } from '@/components/BackLink';
import { t } from '@/i18n/pt-BR';
import { cycleBadge } from '@/lib/dates';
import { absMoney, balanceDirection, linkedCycles } from '../balance';
import classes from '../components/CycleBalance.module.css';
import { CYCLE_PARAM } from '../components/CycleBalanceDetail';
import { CycleBalanceRow } from '../components/CycleBalanceRow';
import { ShareStatementButton } from '../components/ShareStatementButton';
import { usePeopleList } from '../hooks/usePeople';
import { usePersonBalances } from '../hooks/usePersonBalances';

/** `?zerados=1` liga "Mostrar ciclos zerados" (na URL, para voltar com ele). */
const ZERO_PARAM = 'zerados';

/** "Parceira te deve R$ 682,10", "Você deve R$ 50,00 a Mãe" ou "Você e Mãe estão em dia". */
function Total({ name, cents }: { name: string; cents: number }) {
  const direction = balanceDirection(cents);
  const amount = <span className={classes.totalAmount}>{absMoney(cents)}</span>;
  return (
    <p className={classes.total} data-direction={direction}>
      {direction === 'owes_me' && (
        <>
          {t('people.statement.total.owesMe', { name })} {amount}
        </>
      )}
      {direction === 'i_owe' && (
        <>
          {t('people.statement.total.iOwe')} {amount} {t('people.statement.total.to', { name })}
        </>
      )}
      {direction === 'settled' && t('people.statement.total.settled', { name })}
    </p>
  );
}

/**
 * `/pessoas/:personId` (FE-070): o extrato de uma pessoa. O saldo total no topo e, ciclo a ciclo,
 * o que ela paga, o que eu pago e o que sobrou; abrir um ciclo mostra os itens de cada lado, os
 * acertos e as transferências, com link para o outro ciclo (`?ciclo=`, FE-084).
 */
export function PersonStatementPage() {
  const { personId } = useParams();
  const [params, setParams] = useSearchParams();
  const includeZero = params.get(ZERO_PARAM) === '1';
  const query = usePersonBalances(personId, { includeZero });
  const listed = usePeopleList().data?.find((p) => p.id === personId);
  const openCycleId = useWorkspace().data?.open_cycle_id;
  const openCycle = useCycle(openCycleId).data;
  const canEdit = useCan('editor');

  const setIncludeZero = (on: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (on) next.set(ZERO_PARAM, '1');
        else next.delete(ZERO_PARAM);
        return next;
      },
      { replace: true },
    );

  const clearFocus = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(CYCLE_PARAM);
        return next;
      },
      { replace: true },
    );

  // Excluído em outro aparelho: some daqui também. Outra falha mantém o que já está na tela.
  const notFound = isApiError(query.error) && query.error.status === 404;
  if (notFound || query.isLoadingError) {
    return (
      <Stack gap="lg">
        <BackLink to="/pessoas">{t('people.statement.back')}</BackLink>
        {notFound ? (
          <EmptyState
            icon={<IconSearch size={30} stroke={1.5} />}
            title={t('people.statement.notFound')}
            description={t('people.statement.notFoundBody')}
            headingOrder={2}
          />
        ) : (
          <Stack gap="sm" align="flex-start">
            <Text role="alert">
              {t('people.statement.loadError')} {errorMessage(query.error)}
            </Text>
            <Button variant="default" onClick={() => void query.refetch()}>
              {t('actions.retry')}
            </Button>
          </Stack>
        )}
      </Stack>
    );
  }

  const data = query.data;
  if (!data) {
    return (
      <Stack gap="lg" role="status" aria-label={t('app.loading')}>
        <Skeleton height={16} width={90} />
        <Skeleton height={36} width="40%" />
        <Skeleton height={44} width="60%" />
        <Skeleton height={66} />
        <Skeleton height={66} />
      </Stack>
    );
  }

  const { person, cycles } = data;

  // "Eu" não tem extrato: a API responde vazio, e a lista de pessoas não tem link para cá.
  if (listed?.is_self) {
    return (
      <Stack gap="lg">
        <BackLink to="/pessoas">{t('people.statement.back')}</BackLink>
        <EmptyState
          icon={<IconUser size={30} stroke={1.5} />}
          title={t('people.statement.self')}
          description={t('people.statement.selfBody')}
          headingOrder={2}
        />
      </Stack>
    );
  }

  return (
    <Stack gap="xl">
      <Stack gap="sm">
        <BackLink to="/pessoas">{t('people.statement.back')}</BackLink>
        <Group gap="sm" align="center">
          <Title order={1} size="h2">
            {person.name}
          </Title>
          {listed?.archived_at && (
            <Badge color="gray" variant="light" radius="sm" tt="none">
              {t('registry.archived')}
            </Badge>
          )}
        </Group>
        <Group justify="space-between" align="flex-end" gap="md">
          <Total name={person.name} cents={data.total_balance_cents} />
          <Group gap="sm">
            {cycles.length > 0 && (
              <ShareStatementButton person={person} includeZero={includeZero} />
            )}
            {canEdit && listed?.archived_at === null && (
              <Button
                leftSection={<IconCash size={18} aria-hidden="true" />}
                onClick={() =>
                  setParams((current) => settlementDialogParams(current, { personId: person.id }))
                }
              >
                {t('settlements.action')}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>

      <Stack gap="sm">
        <Switch
          label={t('people.statement.showZero')}
          checked={includeZero}
          onChange={(event) => setIncludeZero(event.currentTarget.checked)}
        />
        {cycles.length === 0 ? (
          <EmptyState
            icon={<IconReceipt size={30} stroke={1.5} />}
            title={t(
              includeZero ? 'people.statement.empty.title' : 'people.statement.emptyOpen.title',
            )}
            description={t(
              includeZero ? 'people.statement.empty.body' : 'people.statement.emptyOpen.body',
              { name: person.name },
            )}
            headingOrder={2}
          />
        ) : (
          <ul className={classes.list} aria-label={t('people.statement.cyclesLabel')}>
            {cycles.map((cycle) => (
              <CycleBalanceRow
                key={cycle.cycle_id}
                person={person}
                cycle={cycle}
                badge={cycleBadge(cycle, openCycle)}
                canEdit={canEdit}
                linked={linkedCycles(cycles, cycle.cycle_id)}
                focused={cycle.cycle_id === params.get(CYCLE_PARAM)}
                onUnfocus={clearFocus}
              />
            ))}
          </ul>
        )}
      </Stack>
    </Stack>
  );
}
