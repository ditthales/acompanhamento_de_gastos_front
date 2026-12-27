import {
  Button,
  Group,
  NativeSelect,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconChartLine, IconCreditCard, IconPlus, IconUserDollar } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import type { DataTableSort } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { useAccounts } from '@/features/accounts/api';
import { useCan } from '@/features/auth/guards';
import { useCategories } from '@/features/categories/api';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { planDialogParams } from '../components/InstallmentPlanDialog';
import { InstallmentTable } from '../components/InstallmentTable';
import { InstallmentTotals } from '../components/InstallmentTotals';
import { useInstallmentPlans, type PlanStateFilter } from '../hooks/useInstallmentPlans';
import { nextSort, sortPlans } from '../lib/sort';

const STATES: PlanStateFilter[] = ['active', 'not_started', 'finished', 'cancelled', 'all'];

/** `?tipo=receber`: o que me pagam. */
const RECEIVE = 'receber';

const isState = (value: string | null): value is PlanStateFilter =>
  STATES.includes(value as PlanStateFilter);

/** `?mes=2026-12` → `2026-12-01`; inválido ou ausente, `undefined` (o servidor escolhe). */
function monthParam(value: string | null): string | undefined {
  return value && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : undefined;
}

/**
 * `/prestacoes` (FE-060): a tabela de Prestações do mês. Parcela atual, restantes, saldo e
 * término vêm calculados do servidor (BE-080) para o mês escolhido; os filtros ficam na URL
 * (`mes`, `situacao`, `local`) para o link poder ser compartilhado. Com `tipo=receber`, mostra o que me
 * pagam em parcelas (FE-135), que não tem local nem divisão e não entra na projeção.
 */
export function InstallmentsPage() {
  const [params, setParams] = useSearchParams();
  const month = monthParam(params.get('mes'));
  const stateParam = params.get('situacao');
  const state: PlanStateFilter = isState(stateParam) ? stateParam : 'active';
  const income = params.get('tipo') === RECEIVE;
  const accountId = income ? undefined : (params.get('local') ?? undefined);

  const query = useInstallmentPlans({
    month,
    state,
    account_id: accountId,
    ...(income ? { type: 'income' as const } : {}),
  });
  const accounts = useAccounts().data;
  const categories = useCategories().data;
  const categoryMap = useMemo(
    () => new Map((categories ?? []).map((c) => [c.id, c])),
    [categories],
  );
  const [sort, setSort] = useState<DataTableSort | null>(null);
  const canEdit = useCan('editor');

  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const referenceMonth = query.data?.reference_month ?? month;
  const rows = useMemo(() => sortPlans(query.data?.items ?? [], sort), [query.data, sort]);
  const accountOptions = (accounts ?? [])
    .filter((a) => a.kind === 'credit_card' || a.kind === 'loan' || a.id === accountId)
    .map((a) => ({ value: a.id, label: a.name }));

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('installments.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={96} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </Stack>
    );
  } else {
    const filtered = state !== 'active' || accountId !== undefined;
    content = (
      <Stack gap="lg" aria-busy={query.isPlaceholderData || undefined}>
        <InstallmentTotals
          totals={query.data.totals}
          referenceMonth={query.data.reference_month}
          income={income}
        />
        <InstallmentTable
          plans={rows}
          income={income}
          categories={categoryMap}
          sort={sort}
          onSort={(key) => setSort((current) => nextSort(current, key))}
          empty={
            <EmptyState
              icon={
                income ? (
                  <IconUserDollar size={30} stroke={1.5} />
                ) : (
                  <IconCreditCard size={30} stroke={1.5} />
                )
              }
              title={t(income ? 'installments.income.emptyTitle' : 'installments.empty.title')}
              description={
                income
                  ? t(`installments.income.${filtered ? 'emptyFiltered' : 'emptyActive'}`)
                  : filtered
                    ? t('installments.empty.filtered')
                    : t('installments.empty.active', {
                        month: formatMonth(query.data.reference_month),
                      })
              }
              headingOrder={2}
            />
          }
        />
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" gap="md">
        <Stack gap={4} style={{ flex: '1 1 320px' }}>
          <Title order={1} size="h2">
            {t('installments.title')}
          </Title>
          <Text c="dimmed" size="sm" maw={560}>
            {t(income ? 'installments.income.description' : 'installments.description')}
          </Text>
        </Stack>
        <Group gap="xs">
          {!income && (
            <>
              <Button
                component={Link}
                to="/prestacoes/projecao"
                variant="default"
                leftSection={<IconChartLine size={18} aria-hidden="true" />}
              >
                {t('installments.projection')}
              </Button>
              <Button component={Link} to="/prestacoes/credores" variant="default">
                {t('installments.byCreditor')}
              </Button>
            </>
          )}
          {canEdit && (
            <Button
              leftSection={<IconPlus size={18} aria-hidden="true" />}
              onClick={() =>
                setParams(
                  (current) => planDialogParams(current, { type: income ? 'income' : 'expense' }),
                  { replace: true },
                )
              }
            >
              {t(income ? 'installments.income.newPlan' : 'installments.newPlan')}
            </Button>
          )}
        </Group>
      </Group>

      <SegmentedControl
        aria-label={t('installments.types.label')}
        value={income ? 'income' : 'expense'}
        onChange={(value) => {
          setSort(null);
          setParam('tipo', value === 'income' ? RECEIVE : null);
        }}
        data={(['expense', 'income'] as const).map((type) => ({
          value: type,
          label: t(`installments.types.${type}`),
        }))}
        style={{ alignSelf: 'flex-start' }}
      />

      <Group gap="md" align="flex-end">
        <TextInput
          type="month"
          label={t('installments.filters.month')}
          value={referenceMonth ? referenceMonth.slice(0, 7) : ''}
          onChange={(event) => setParam('mes', event.currentTarget.value || null)}
          w={180}
        />
        <NativeSelect
          label={t('installments.filters.state')}
          value={state}
          onChange={(event) =>
            setParam(
              'situacao',
              event.currentTarget.value === 'active' ? null : event.currentTarget.value,
            )
          }
          data={STATES.map((s) => ({ value: s, label: t(`installments.filters.states.${s}`) }))}
          w={180}
        />
        {!income && (
          <NativeSelect
            label={t('installments.filters.account')}
            value={accountId ?? ''}
            onChange={(event) => setParam('local', event.currentTarget.value || null)}
            data={[{ value: '', label: t('installments.filters.allAccounts') }, ...accountOptions]}
            w={200}
          />
        )}
      </Group>

      {content}
    </Stack>
  );
}
