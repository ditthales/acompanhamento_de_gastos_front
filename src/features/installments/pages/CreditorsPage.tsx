import {
  Anchor,
  Button,
  Group,
  NativeSelect,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconArrowLeft, IconBuildingBank } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { DataTable, type DataColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ACCOUNT_KINDS } from '@/features/accounts/schemas';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import classes from '../components/Projection.module.css';
import { useInstallmentsByAccount } from '../hooks/useInstallmentsByAccount';
import type { InstallmentsByAccount } from '../types';

type Row = InstallmentsByAccount['items'][number];

/** As opções do contador da planilha: "terminam em até N parcelas". */
const MAX_REMAINING_OPTIONS = [1, 2, 3, 6, 12] as const;

function monthParam(value: string | null): string | undefined {
  return value && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : undefined;
}

function maxParam(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  return Number(value);
}

const kindLabel = (kind: string) =>
  (ACCOUNT_KINDS as readonly string[]).includes(kind)
    ? t(`accounts.kinds.${kind as (typeof ACCOUNT_KINDS)[number]}`)
    : kind;

/** Prestações (FE-060) do local, no mesmo mês: `?local=…&mes=…`, os filtros que aquela tela lê. */
export const installmentsOfAccount = (accountId: string, month: string) =>
  `/prestacoes?${new URLSearchParams({ local: accountId, mes: month.slice(0, 7) }).toString()}`;

/** O credor é a conta ou a pessoa para quem vai o dinheiro (FE-136). */
const creditorName = (row: Row) => row.person_name ?? row.account_name ?? '';

const money = (cents: number) => <span className={classes.num}>{formatMoney(cents)}</span>;

/**
 * `/prestacoes/credores` (FE-064): "pra quitar" e "por mês" de cada cartão, loja, empréstimo ou
 * pessoa, como na aba `divisão`. Os números vêm do servidor (BE-086), sobre os planos em andamento no
 * mês; o rodapé só soma as linhas. Sem o filtro, a soma do "pra quitar" é o saldo devedor total
 * de Prestações no mesmo mês. Filtros na URL (`month`, `max_remaining`).
 */
export function CreditorsPage() {
  const [params, setParams] = useSearchParams();
  const month = monthParam(params.get('month'));
  const maxRemaining = maxParam(params.get('max_remaining'));
  const query = useInstallmentsByAccount({ month, max_remaining: maxRemaining });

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

  const columns: DataColumn<Row>[] = [
    {
      key: 'account',
      header: t('creditors.columns.account'),
      render: (row) => (
        <Anchor
          component={Link}
          to={
            row.person_id
              ? `/pessoas/${encodeURIComponent(row.person_id)}`
              : installmentsOfAccount(row.account_id ?? '', query.data!.reference_month)
          }
          fw={600}
          aria-label={t(row.person_id ? 'creditors.openPerson' : 'creditors.openAccount', {
            name: creditorName(row),
          })}
        >
          {creditorName(row)}
        </Anchor>
      ),
    },
    {
      key: 'kind',
      header: t('creditors.columns.kind'),
      render: (row) => (row.kind ? kindLabel(row.kind) : t('creditors.person')),
    },
    {
      key: 'plans',
      header: t('creditors.columns.plans'),
      align: 'right',
      render: (row) => <span className={classes.num}>{row.plans_count}</span>,
    },
    {
      key: 'monthly',
      header: t('creditors.columns.monthly'),
      align: 'right',
      render: (row) => money(row.monthly_cents),
      sum: (row) => row.monthly_cents,
    },
    {
      key: 'outstanding',
      header: t('creditors.columns.outstanding'),
      align: 'right',
      render: (row) => money(row.outstanding_cents),
      sum: (row) => row.outstanding_cents,
    },
    {
      key: 'mine',
      header: t('creditors.columns.mine'),
      align: 'right',
      render: (row) => money(row.my_outstanding_cents),
      sum: (row) => row.my_outstanding_cents,
    },
  ];

  let content;
  if (query.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('creditors.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </Stack>
    );
  } else {
    const shownMonth = formatMonth(query.data.reference_month);
    content = (
      <div aria-busy={query.isPlaceholderData || undefined}>
        <DataTable
          label={t('creditors.tableLabel')}
          columns={columns}
          rows={query.data.items}
          rowKey={(row) => row.person_id ?? row.account_id ?? ''}
          empty={
            <EmptyState
              icon={<IconBuildingBank size={30} stroke={1.5} />}
              title={t('creditors.empty.title')}
              description={
                maxRemaining !== undefined
                  ? t('creditors.empty.filtered', { n: maxRemaining, month: shownMonth })
                  : t('creditors.empty.body', { month: shownMonth })
              }
              headingOrder={2}
            />
          }
        />
      </div>
    );
  }

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Anchor component={Link} to="/prestacoes" size="sm" className={classes.back}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('creditors.back')}
        </Anchor>
        <Title order={1} size="h2">
          {t('creditors.title')}
        </Title>
        <Text c="dimmed" size="sm" maw={560}>
          {t('creditors.description')}
        </Text>
      </Stack>

      <Group gap="md" align="flex-end">
        <TextInput
          type="month"
          label={t('creditors.filters.month')}
          value={referenceMonth ? referenceMonth.slice(0, 7) : ''}
          onChange={(event) => setParam('month', event.currentTarget.value || null)}
          w={180}
        />
        <NativeSelect
          label={t('creditors.filters.maxRemaining')}
          description={t('creditors.filters.maxRemainingHint')}
          value={maxRemaining === undefined ? '' : String(maxRemaining)}
          onChange={(event) => setParam('max_remaining', event.currentTarget.value || null)}
          data={[
            { value: '', label: t('creditors.filters.maxRemainingAll') },
            ...MAX_REMAINING_OPTIONS.map((n) => ({
              value: String(n),
              label: t(`creditors.filters.maxRemainingOption.${n === 1 ? 'one' : 'other'}`, {
                n,
              }),
            })),
          ]}
          w={220}
        />
      </Group>

      {content}
    </Stack>
  );
}
