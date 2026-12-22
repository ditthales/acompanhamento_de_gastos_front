import { ActionIcon, Anchor, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable, type DataColumn } from '@/components/DataTable';
import { MoneyText } from '@/components/MoneyText';
import { toast } from '@/components/Toast';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import type { PersonBalances, Settlement } from '@/features/settlements/types';
import { EDIT_TRANSACTION_DIALOG } from '@/features/transactions/components/TransactionDialog';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { absMoney } from '../balance';
import { useDeleteSettlement } from '../hooks/useDeleteSettlement';
import { usePersonCycleDetail } from '../hooks/usePersonBalances';
import classes from './CycleBalance.module.css';

type Detail = NonNullable<PersonBalances['detail']>;
type Share = Detail['shares'][number];
type PaidByPerson = Detail['paid_by_person'][number];

/** `?ciclo=<id>` no extrato: o ciclo que abre e recebe o foco. */
export const CYCLE_PARAM = 'ciclo';

export interface CycleBalanceDetailProps {
  person: PersonBalances['person'];
  cycle: PersonBalances['cycles'][number];
  canEdit: boolean;
}

/**
 * O que forma o saldo de um ciclo (FE-070): as partes da pessoa nos lançamentos, que somam o
 * "devido", os acertos, que somam o "pago", o que ela pagou por mim e as transferências (FE-084). Cada
 * bloco só aparece com itens. Em ciclo fechado não dá para excluir acerto.
 */
export function CycleBalanceDetail({ person, cycle, canEdit }: CycleBalanceDetailProps) {
  const detail = usePersonCycleDetail(person.id, cycle.cycle_id);
  const accounts = useAccountList().data;
  const remove = useDeleteSettlement();
  const [params] = useSearchParams();
  const [deleting, setDeleting] = useState<Settlement | null>(null);
  const carryoversId = useId();
  const closed = cycle.status === 'closed';
  const canDelete = canEdit && !closed;

  if (detail.isError) {
    return (
      <Group gap="sm">
        <Text role="alert" size="sm">
          {t('people.statement.detailError')} {errorMessage(detail.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void detail.refetch()}>
          {t('actions.retry')}
        </Button>
      </Group>
    );
  }
  if (!detail.data) {
    return (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={20} width={90} />
        <Skeleton height={64} />
      </Stack>
    );
  }

  const editHref = (transactionId: string) => {
    const next = new URLSearchParams(params);
    next.set('dialog', EDIT_TRANSACTION_DIALOG);
    next.set('id', transactionId);
    return `?${next.toString()}`;
  };

  const cycleHref = (cycleId: string) => {
    const next = new URLSearchParams(params);
    next.set(CYCLE_PARAM, cycleId);
    return `?${next.toString()}`;
  };

  const transactionColumns: DataColumn<Share | PaidByPerson>[] = [
    {
      key: 'date',
      header: t('people.statement.shares.date'),
      render: (s) => formatDate(s.occurred_on),
    },
    {
      key: 'description',
      header: t('people.statement.shares.description'),
      render: (s) => (
        <Anchor component={Link} to={editHref(s.transaction_id)} inherit>
          {s.description}
        </Anchor>
      ),
    },
    {
      key: 'amount',
      header: t('people.statement.shares.amount'),
      align: 'right',
      render: (s) => <MoneyText cents={s.amount_cents} />,
    },
  ];

  const shareColumns: DataColumn<Share>[] = [
    ...transactionColumns,
    {
      key: 'share',
      header: t('people.statement.shares.share', { name: person.name }),
      align: 'right',
      render: (s) => <MoneyText cents={s.share_cents} fw={600} />,
      sum: (s) => s.share_cents,
    },
  ];

  const paidColumns: DataColumn<PaidByPerson>[] = [
    ...transactionColumns,
    {
      key: 'mine',
      header: t('people.statement.paidByPerson.mine'),
      align: 'right',
      render: (p) => <MoneyText cents={p.my_amount_cents} fw={600} />,
      sum: (p) => p.my_amount_cents,
    },
  ];

  const settlementColumns: DataColumn<Settlement>[] = [
    {
      key: 'date',
      header: t('people.statement.settlements.date'),
      render: (s) => formatDate(s.settled_on),
    },
    {
      key: 'direction',
      header: t('people.statement.settlements.direction'),
      render: (s) =>
        t(`people.statement.settlements.${s.amount_cents < 0 ? 'paid' : 'received'}`, {
          name: person.name,
        }),
    },
    {
      key: 'account',
      header: t('people.statement.settlements.account'),
      render: (s) =>
        accounts?.find((a) => a.id === s.account_id)?.name ??
        t('people.statement.settlements.noAccount'),
    },
    {
      key: 'notes',
      header: t('people.statement.settlements.notes'),
      render: (s) => s.notes ?? '',
    },
    {
      key: 'amount',
      header: t('people.statement.settlements.amount'),
      align: 'right',
      render: (s) => <MoneyText cents={s.amount_cents} fw={600} />,
      sum: (s) => s.amount_cents,
    },
    ...(canDelete
      ? [
          {
            key: 'actions',
            header: t('people.statement.settlements.actions'),
            align: 'right' as const,
            render: (s: Settlement) => (
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t('people.statement.settlements.delete', {
                  amount: absMoney(s.amount_cents),
                  date: formatDate(s.settled_on),
                })}
                onClick={() => setDeleting(s)}
              >
                <IconTrash size={18} aria-hidden="true" />
              </ActionIcon>
            ),
          },
        ]
      : []),
  ];

  const onDelete = async () => {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting);
      toast.success(t('people.statement.settlements.deleted'));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setDeleting(null);
    }
  };

  const { shares, settlements, paid_by_person: paidByPerson, carryovers } = detail.data;
  const isEmpty = [shares, settlements, paidByPerson, carryovers].every((l) => l.length === 0);
  return (
    <Stack gap="lg">
      {isEmpty && (
        <Text size="sm" c="dimmed">
          {t('people.statement.detailEmpty')}
        </Text>
      )}
      {carryovers.length > 0 && (
        <section>
          <Title order={3} size="h5" mb="xs" id={carryoversId}>
            {t('people.statement.carryovers.title')}
          </Title>
          <ul className={classes.carryovers} aria-labelledby={carryoversId}>
            {carryovers.map((c) => (
              <li key={`${c.direction}-${c.cycle.id}`}>
                <span>
                  {t(`people.statement.carryovers.${c.direction}`)}{' '}
                  <Anchor component={Link} to={cycleHref(c.cycle.id)} inherit>
                    {c.cycle.label}
                  </Anchor>
                </span>{' '}
                <MoneyText
                  cents={c.direction === 'in' ? c.amount_cents : -c.amount_cents}
                  fw={600}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {shares.length > 0 && (
        <section>
          <Title order={3} size="h5" mb="xs">
            {t('people.statement.shares.title')}
          </Title>
          <DataTable
            label={t('people.statement.shares.label', { cycle: cycle.label })}
            columns={shareColumns}
            rows={shares}
            rowKey={(s) => s.transaction_id}
          />
        </section>
      )}
      {paidByPerson.length > 0 && (
        <section>
          <Title order={3} size="h5" mb="xs">
            {t('people.statement.paidByPerson.title', { name: person.name })}
          </Title>
          <DataTable
            label={t('people.statement.paidByPerson.label', {
              name: person.name,
              cycle: cycle.label,
            })}
            columns={paidColumns}
            rows={paidByPerson}
            rowKey={(p) => p.transaction_id}
          />
        </section>
      )}
      {settlements.length > 0 && (
        <section>
          <Title order={3} size="h5" mb="xs">
            {t('people.statement.settlements.title')}
          </Title>
          <DataTable
            label={t('people.statement.settlements.label', { cycle: cycle.label })}
            columns={settlementColumns}
            rows={settlements}
            rowKey={(s) => s.id}
          />
          {closed && canEdit && (
            <Text size="sm" c="dimmed" mt="xs">
              {t('people.statement.settlements.closedHint')}
            </Text>
          )}
        </section>
      )}
      <Anchor
        component={Link}
        to={`/ciclos/${encodeURIComponent(cycle.cycle_id)}/lancamentos?person_id=${encodeURIComponent(person.id)}`}
        size="sm"
        className={classes.transactionsLink}
      >
        {t('people.statement.seeTransactions')}
      </Anchor>

      <ConfirmDialog
        opened={deleting !== null}
        title={t('people.statement.settlements.confirmTitle')}
        message={
          deleting
            ? t('people.statement.settlements.confirmBody', {
                amount: absMoney(deleting.amount_cents),
                date: formatDate(deleting.settled_on),
                name: person.name,
                cycle: cycle.label,
              })
            : ''
        }
        confirmLabel={t('people.statement.settlements.confirm')}
        loading={remove.isPending}
        onConfirm={() => void onDelete()}
        onCancel={() => setDeleting(null)}
      />
    </Stack>
  );
}
