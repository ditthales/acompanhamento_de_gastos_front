import { Anchor, Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { CycleBadge } from '@/components/CycleBadge';
import { EmptyState } from '@/components/EmptyState';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useCategoryList } from '@/features/categories/hooks/useCategories';
import { useAllCycles } from '@/features/cycles/api';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { BackLink } from '@/components/BackLink';
import { t } from '@/i18n/pt-BR';
import { cycleBadge, formatDate } from '@/lib/dates';
import { FlowTotal, flowOf } from '../components/FlowTotal';
import classes from '../components/Search.module.css';
import { EDIT_TRANSACTION_DIALOG } from '../components/TransactionDialog';
import { TransactionFilters } from '../components/TransactionFilters';
import { TransactionRow } from '../components/TransactionRow';
import listClasses from '../components/Transactions.module.css';
import { mergePages, useTransactionSearch } from '../hooks/useTransactions';
import {
  activeCount,
  canSearch,
  clearFilters,
  invalidPeriod,
  readSearchFilters,
  writeFilter,
  type TransactionFilters as Filters,
} from '../lib/filters';
import { groupByCycle } from '../lib/group-by-cycle';

/**
 * Busca em todo o histórico (`/busca?q=…`, FE-120): um pedaço do nome acha o lançamento em qualquer
 * ciclo. O texto e os filtros ficam na URL; os resultados vêm por ciclo, do mais novo para o mais
 * antigo, com o total do servidor no topo. Abrir um lançamento põe a edição por cima, então fechar
 * ou voltar devolve a lista na mesma posição.
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const filters = readSearchFilters(params);
  const ready = canSearch(filters);
  const search = useTransactionSearch(filters);
  const cycles = useAllCycles().data ?? [];
  const accounts = useAccountList().data ?? [];
  const categories = useCategoryList().data ?? [];
  const people = usePeopleList().data ?? [];
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name;

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setParams((current) => writeFilter(current, key, value), { replace: true });
  /** Os filtros saem; o que foi digitado fica. */
  const dropFilters = () =>
    setParams((current) => writeFilter(clearFilters(current), 'q', current.get('q') ?? ''), {
      replace: true,
    });
  const editHref = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('dialog', EDIT_TRANSACTION_DIALOG);
    next.set('id', id);
    return `?${next.toString()}`;
  };

  const items = mergePages(search.data?.pages);
  const totals = search.data?.pages[0]?.totals;
  const openCycle = cycles.find((c) => c.status === 'open') ?? null;

  let content;
  if (invalidPeriod(filters)) {
    content = null;
  } else if (!ready) {
    content = (
      <EmptyState
        icon={<IconSearch size={30} stroke={1.5} />}
        title={t('search.startTitle')}
        description={t('search.startHint')}
      />
    );
  } else if (search.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('transactions.list.loadError')} {errorMessage(search.error)}
        </Text>
        <Button variant="default" onClick={() => void search.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!search.data) {
    content = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={28} width={260} />
        <Skeleton height={140} />
        <Skeleton height={100} />
      </Stack>
    );
  } else if (items.length === 0) {
    const filtered = activeCount(filters) > 0;
    content = (
      <EmptyState
        icon={<IconSearch size={30} stroke={1.5} />}
        title={t('search.emptyTitle', { q: filters.q })}
        description={t(filtered ? 'search.emptyFiltered' : 'search.emptyHint')}
        action={
          filtered ? { label: t('transactions.filters.clear'), onClick: dropFilters } : undefined
        }
      />
    );
  } else {
    content = (
      <Stack
        gap="md"
        className={classes.results}
        data-stale={search.isPlaceholderData || undefined}
        aria-busy={search.isPlaceholderData}
      >
        {groupByCycle(items, cycles).map(({ cycleId, cycle, items: rows }) => {
          const label = cycle?.label ?? t('search.otherCycle');
          return (
            <section
              key={cycleId}
              className={classes.cycle}
              aria-label={t('search.results', { label })}
            >
              <header className={classes.cycleHead}>
                <h2 className={classes.cycleName}>
                  <Anchor
                    component={Link}
                    to={`/ciclos/${encodeURIComponent(cycleId)}/lancamentos`}
                    inherit
                    c="inherit"
                  >
                    {label}
                  </Anchor>
                </h2>
                {cycle && (
                  <>
                    <CycleBadge kind={cycleBadge(cycle, openCycle)} />
                    <span className={classes.cyclePeriod}>
                      {t('search.period', {
                        start: formatDate(cycle.start_date),
                        end: formatDate(cycle.end_date),
                      })}
                    </span>
                  </>
                )}
              </header>
              <ul className={listClasses.rows}>
                {rows.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    transaction={tx}
                    category={categories.find((c) => c.id === tx.category_id) ?? null}
                    accountName={
                      tx.account_id === null
                        ? t('transactions.list.noAccount')
                        : (accounts.find((a) => a.id === tx.account_id)?.name ??
                          t('transactions.list.archivedAccount'))
                    }
                    payerName={
                      tx.paid_by_person_id === null
                        ? undefined
                        : (nameOf(tx.paid_by_person_id) ?? '')
                    }
                    counterpartyName={nameOf(tx.counterparty_person_id)}
                    editHref={editHref(tx.id)}
                    highlight={filters.q}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        {search.hasNextPage && (
          <Button
            variant="default"
            onClick={() => void search.fetchNextPage()}
            loading={search.isFetchingNextPage}
            className={listClasses.loadMore}
          >
            {t('transactions.list.loadMore')}
          </Button>
        )}
      </Stack>
    );
  }

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <BackLink to="/">{t('nav.dashboard')}</BackLink>
        <Title order={1} size="h2">
          {t('search.title')}
        </Title>
      </Stack>
      <TransactionFilters
        history
        filters={filters}
        accounts={accounts}
        onChange={setFilter}
        onClear={dropFilters}
      />
      {/* Fica sempre na tela para o leitor anunciar o total quando ele muda. */}
      <div role="status" aria-label={t('search.summary')} className={classes.summary}>
        {ready &&
          totals &&
          totals.count > 0 &&
          !search.isPlaceholderData &&
          !search.isLoadingError && (
            <>
              <span>
                {totals.count === 1
                  ? t('transactions.list.countOne')
                  : t('transactions.list.count', { count: totals.count })}
              </span>
              <FlowTotal {...flowOf(totals, 'total')} />
            </>
          )}
      </div>
      {content}
    </Stack>
  );
}
