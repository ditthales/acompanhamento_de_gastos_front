import { Button, Group, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useCan } from '@/features/auth/guards';
import { useToday } from '@/features/auth/hooks/useToday';
import { useCategoryList } from '@/features/categories/hooks/useCategories';
import { useCycle } from '@/features/cycles/api';
import type { Statement } from '@/features/cycles/types';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { CloseStatementDialog } from '@/features/dashboard/components/CloseStatementDialog';
import { useSettleToggle } from '@/features/dashboard/hooks/useSettleToggle';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { AccountGroup, statementItem, transactionItem } from '../components/AccountGroup';
import { FlowTotal, flowOf } from '../components/FlowTotal';
import { SettleBadge } from '../components/SettleBadge';
import { EDIT_TRANSACTION_DIALOG } from '../components/TransactionDialog';
import { TransactionFilters } from '../components/TransactionFilters';
import { TransactionRow } from '../components/TransactionRow';
import { WaitingTransactions } from '../components/WaitingTransactions';
import classes from '../components/Transactions.module.css';
import { mergePages, useCycleTransactions } from '../hooks/useTransactions';
import { useCycleStatements } from '../hooks/useStatements';
import {
  clearFilters,
  hasFilters,
  readFilters,
  readShare,
  readView,
  showsWholeAccounts,
  writeFilter,
  type TransactionFilters as Filters,
} from '../lib/filters';
import { groupTransactions } from '../lib/group-transactions';
import type { Transaction } from '../types';

/**
 * Lançamentos do ciclo (`/ciclos/:cycleId/lancamentos`, FE-050): os blocos INTER, NU… da aba
 * mensal como grupos por conta (ou tudo numa lista por data), com filtros na URL, totais do
 * filtro inteiro vindos do servidor e "Carregar mais" pelo `next_cursor`. Fora de cartão, cada
 * linha tem o selo "Pendente"/"Pago" (FE-054), com o mesmo otimista e "Desfazer" do checklist.
 */
export function TransactionsPage() {
  const { cycleId = '' } = useParams();
  const cycle = useCycle(cycleId).data;
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const view = readView(params);
  const share = readShare(params);

  const accounts = useAccountList().data ?? [];
  const categories = useCategoryList().data ?? [];
  const people = usePeopleList().data ?? [];
  const transactions = useCycleTransactions(cycleId, filters);
  const statements = useCycleStatements(cycleId).data ?? [];
  const toggle = useSettleToggle(cycleId);
  const canPay = useCan('editor') && cycle?.status !== 'closed';
  const [payingId, setPayingId] = useState<string | null>(null);
  const [closing, setClosing] = useState<Statement | null>(null);
  const today = useToday();

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setParams((current) => writeFilter(current, key, value), { replace: true });
  const setParam = (name: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === null) next.delete(name);
        else next.set(name, value);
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
    setPayingId(statement.id);
    toggle(statementItem(statement), true, { onSettled: () => setPayingId(null) });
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
  const isCard = (id: string | null) =>
    id !== null && accounts.find((a) => a.id === id)?.kind === 'credit_card';
  /**
   * Lançamento de cartão não tem selo: quem é paga é a fatura, no cabeçalho do grupo. A coluna
   * fica reservada vazia para as colunas dos blocos continuarem alinhadas.
   */
  const settleOf = (tx: Transaction) => {
    if (isCard(tx.account_id)) return null;
    return (
      <SettleBadge
        transaction={tx}
        today={today}
        // O que outra pessoa pagou está sempre pago (BE-111).
        canSettle={canPay && tx.paid_by_person_id === null}
        onToggle={(transaction, settled) => toggle(transactionItem(transaction), settled)}
      />
    );
  };
  const row = (tx: Transaction, withAccount: boolean) => (
    <TransactionRow
      key={tx.id}
      transaction={tx}
      category={categoryOf(tx.category_id)}
      accountName={withAccount ? accountName(tx.account_id) : undefined}
      payerName={
        tx.paid_by_person_id === null
          ? undefined
          : (people.find((p) => p.id === tx.paid_by_person_id)?.name ?? '')
      }
      counterpartyName={people.find((p) => p.id === tx.counterparty_person_id)?.name}
      editHref={editHref(tx.id)}
      settle={settleOf(tx)}
    />
  );

  // O resto da fatura anterior não tem "minha parte": só entra no valor cheio.
  const whole = share === 'total' && showsWholeAccounts(filters);
  // Fatura só com o resto da anterior, ou fechada: o cartão aparece mesmo sem compra no ciclo.
  const carriedCards = statements
    .filter(
      (s) =>
        whole &&
        (s.carried_in_cents > 0 || s.closed_on !== null) &&
        (filters.account_id.length === 0 || filters.account_id.includes(s.account_id)),
    )
    .map((s) => s.account_id);

  let content;
  if (transactions.isLoadingError) {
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
  } else if (items.length === 0 && (view === 'lista' || carriedCards.length === 0)) {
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
        {groupTransactions(items, accounts, totals?.by_account ?? [], carriedCards).map((group) => {
          const statement =
            group.account?.kind === 'credit_card'
              ? (statements.find((s) => s.account_id === group.accountId) ?? null)
              : null;
          return (
            <AccountGroup
              key={group.accountId ?? 'none'}
              group={group}
              statement={statement}
              share={share}
              complete={whole}
              canPay={canPay}
              paying={statement !== null && payingId === statement.id}
              onPay={pay}
              onCloseStatement={setClosing}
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
        <Group gap="sm">
          <SegmentedControl
            aria-label={t('transactions.list.share')}
            value={share}
            onChange={(value) => setParam('share', value === 'mine' ? 'mine' : null)}
            data={[
              { value: 'total', label: t('transactions.list.shareTotal') },
              { value: 'mine', label: t('transactions.list.shareMine') },
            ]}
          />
          <SegmentedControl
            aria-label={t('transactions.list.view')}
            value={view}
            onChange={(value) => setParam('view', value === 'lista' ? 'lista' : null)}
            data={[
              { value: 'conta', label: t('transactions.list.byAccount') },
              { value: 'lista', label: t('transactions.list.flat') },
            ]}
          />
        </Group>
      </Group>

      <WaitingTransactions cycleId={cycleId} />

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
            {t(share === 'mine' ? 'transactions.list.shareMine' : 'transactions.list.shareTotal')}
            {': '}
            <FlowTotal {...flowOf(totals, share)} />
          </span>
        </footer>
      )}

      <CloseStatementDialog
        statement={closing && { id: closing.id, label: closing.account_name }}
        cycleId={cycleId}
        onClose={() => setClosing(null)}
      />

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
