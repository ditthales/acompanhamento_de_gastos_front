import { Button, Group, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { toast } from '@/components/Toast';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useCan } from '@/features/auth/guards';
import { useCategoryList } from '@/features/categories/hooks/useCategories';
import { useCycle } from '@/features/cycles/api';
import type { Statement } from '@/features/cycles/types';
import { useSettleItem } from '@/features/dashboard/hooks/useChecklist';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { AccountGroup, statementItem } from '../components/AccountGroup';
import { TransactionFilters } from '../components/TransactionFilters';
import { TransactionRow } from '../components/TransactionRow';
import classes from '../components/Transactions.module.css';
import { mergePages, useCycleTransactions } from '../hooks/useTransactions';
import { useCycleStatements } from '../hooks/useStatements';
import {
  clearFilters,
  hasFilters,
  readFilters,
  readView,
  writeFilter,
  type TransactionFilters as Filters,
  type TransactionView,
} from '../lib/filters';
import { groupTransactions } from '../lib/group-transactions';

/** "Editar lançamento" (FE-053) abre por `?dialog=editar&id=…`, sobre esta tela. */
export const EDIT_TRANSACTION_DIALOG = 'editar';

/**
 * Lançamentos do ciclo (`/ciclos/:cycleId/lancamentos`, FE-050): os blocos INTER, NU… da aba
 * mensal como grupos por conta (ou tudo numa lista por data), com filtros na URL, totais do
 * filtro inteiro vindos do servidor e "Carregar mais" pelo `next_cursor`.
 */
export function TransactionsPage() {
  const { cycleId = '' } = useParams();
  const cycle = useCycle(cycleId).data;
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const view = readView(params);

  const accounts = useAccountList().data ?? [];
  const categories = useCategoryList().data ?? [];
  const transactions = useCycleTransactions(cycleId, filters);
  const statements = useCycleStatements(cycleId).data ?? [];
  const settle = useSettleItem(cycleId);
  const canPay = useCan('editor') && cycle?.status !== 'closed';
  const [payingId, setPayingId] = useState<string | null>(null);

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setParams((current) => writeFilter(current, key, value), { replace: true });
  const setView = (value: TransactionView) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === 'lista') next.set('view', 'lista');
        else next.delete('view');
        return next;
      },
      { replace: true },
    );
  const editHref = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('dialog', EDIT_TRANSACTION_DIALOG);
    next.set('id', id);
    return `?${next.toString()}`;
  };

  const pay = (statement: Statement) => {
    const item = statementItem(statement);
    setPayingId(statement.id);
    settle.mutate(
      { item, settled: true },
      {
        onSuccess: () =>
          toast.success(t('dashboard.checklist.paid', { label: item.label }), {
            onUndo: () =>
              settle.mutate(
                { item, settled: false },
                { onError: (error) => toast.error(errorMessage(error)) },
              ),
          }),
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => setPayingId(null),
      },
    );
  };

  if (!cycle) return null;

  const firstPage = transactions.data?.pages[0];
  const items = mergePages(transactions.data?.pages);
  const totals = firstPage?.totals;
  const categoryOf = (id: string | null) => categories.find((c) => c.id === id) ?? null;
  const accountName = (id: string | null) =>
    id === null
      ? t('transactions.list.noAccount')
      : (accounts.find((a) => a.id === id)?.name ?? t('transactions.list.archivedAccount'));
  const row = (tx: (typeof items)[number], withAccount: boolean) => (
    <TransactionRow
      key={tx.id}
      transaction={tx}
      category={categoryOf(tx.category_id)}
      accountName={withAccount ? accountName(tx.account_id) : undefined}
      editHref={editHref(tx.id)}
    />
  );

  let content;
  if (transactions.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('transactions.list.loadError')} {errorMessage(transactions.error)}
        </Text>
        <Button variant="default" onClick={() => void transactions.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!transactions.data) {
    content = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={48} />
        <Skeleton height={180} />
        <Skeleton height={120} />
      </Stack>
    );
  } else if (items.length === 0) {
    content = hasFilters(filters) ? (
      <EmptyState
        title={t('transactions.list.emptyFiltered')}
        action={{
          label: t('transactions.filters.clear'),
          onClick: () => setParams((current) => clearFilters(current), { replace: true }),
        }}
      />
    ) : (
      <EmptyState
        title={t('transactions.list.empty')}
        description={t('transactions.list.emptyHint')}
      />
    );
  } else if (view === 'conta') {
    content = (
      <Stack gap="lg">
        {groupTransactions(items, accounts, totals?.by_account ?? []).map((group) => {
          const statement =
            group.account?.kind === 'credit_card'
              ? (statements.find((s) => s.account_id === group.accountId) ?? null)
              : null;
          return (
            <AccountGroup
              key={group.accountId ?? 'none'}
              group={group}
              statement={statement}
              canPay={canPay}
              paying={statement !== null && payingId === statement.id}
              onPay={pay}
            >
              {group.items.map((tx) => row(tx, false))}
            </AccountGroup>
          );
        })}
      </Stack>
    );
  } else {
    content = (
      <section className={classes.group} aria-label={t('transactions.list.flatLabel')}>
        <ul className={classes.rows} aria-label={t('transactions.list.flatLabel')}>
          {items.map((tx) => row(tx, true))}
        </ul>
      </section>
    );
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end" gap="sm">
        <Stack gap={2}>
          <Title order={1} size="h2">
            {t('transactions.list.title')}
          </Title>
          <Text size="sm" c="dimmed" className={classes.tabular}>
            {t('transactions.list.subtitle', {
              label: cycle.label,
              start: formatDate(cycle.start_date),
              end: formatDate(cycle.end_date),
            })}
          </Text>
        </Stack>
        <SegmentedControl
          aria-label={t('transactions.list.view')}
          value={view}
          onChange={(value) => setView(value === 'lista' ? 'lista' : 'conta')}
          data={[
            { value: 'conta', label: t('transactions.list.byAccount') },
            { value: 'lista', label: t('transactions.list.flat') },
          ]}
        />
      </Group>

      <TransactionFilters
        filters={filters}
        accounts={accounts}
        onChange={setFilter}
        onClear={() => setParams((current) => clearFilters(current), { replace: true })}
      />

      {content}

      {totals && items.length > 0 && (
        <footer className={classes.footer}>
          <span>
            {totals.count === 1
              ? t('transactions.list.countOne')
              : t('transactions.list.count', { count: totals.count })}
          </span>
          <span>
            {t('transactions.list.totals', {
              amount: formatMoney(totals.amount_cents),
              mine: formatMoney(totals.my_amount_cents),
            })}
          </span>
        </footer>
      )}

      {transactions.hasNextPage && (
        <Button
          variant="default"
          onClick={() => void transactions.fetchNextPage()}
          loading={transactions.isFetchingNextPage}
          className={classes.loadMore}
        >
          {t('transactions.list.loadMore')}
        </Button>
      )}
    </Stack>
  );
}
