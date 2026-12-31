import { Button, Group, MultiSelect, Select, Switch } from '@mantine/core';
import { IconAdjustmentsHorizontal, IconX } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import type { Account } from '@/features/accounts/types';
import { useCategories } from '@/features/categories/api';
import { categoryTree } from '@/features/categories/tree';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import {
  activeCount,
  hasFilters,
  invalidPeriod,
  type TransactionFilters as Filters,
} from '../lib/filters';
import { PeriodField } from './PeriodField';
import { SearchBox } from './SearchBox';
import { HISTORY_SEARCH_ID } from './SearchTrigger';
import classes from './Transactions.module.css';

export interface TransactionFiltersProps {
  filters: Filters;
  accounts: readonly Account[];
  onChange: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  onClear: () => void;
  /** Busca em todos os ciclos (FE-120): período no lugar de parcelas e pendentes. */
  history?: boolean;
}

/**
 * Barra de filtros da lista (FE-050): busca (300 ms depois de parar de digitar), contas,
 * categorias, tipo, pessoa, parcelas e "Só pendentes". Tudo vai para a URL pela página.
 */
export function TransactionFilters({
  filters,
  accounts,
  onChange,
  onClear,
  history = false,
}: TransactionFiltersProps) {
  const categories = useCategories().data;
  const people = usePeople().data;
  // No celular, só a busca fica à mostra; o resto abre em "Filtros".
  const [open, setOpen] = useState(false);
  const active = activeCount(filters);

  const categoryOptions = useMemo(() => {
    const all = categories ?? [];
    return [
      ...categoryTree(
        all,
        all.filter((c) => c.archived_at === null || filters.category_id.includes(c.id)),
      ).map((n) => ({ value: n.id, label: n.path })),
      { value: 'none', label: t('transactions.filters.noCategory') },
    ];
  }, [categories, filters.category_id]);

  const accountOptions = [
    ...accounts
      .filter((a) => a.archived_at === null || filters.account_id.includes(a.id))
      .map((a) => ({ value: a.id, label: a.name })),
    { value: 'none', label: t('transactions.list.noAccount') },
  ];

  return (
    <div
      className={classes.filters}
      role="group"
      aria-label={t('transactions.filters.label')}
      data-open={open || undefined}
      data-history={history || undefined}
    >
      <SearchBox
        className={classes.search}
        label={t(history ? 'search.field' : 'transactions.filters.search')}
        value={filters.q}
        onSearch={(value) => onChange('q', value)}
        {...(history && { id: HISTORY_SEARCH_ID, autoFocus: filters.q === '' })}
      />
      <Button
        variant="default"
        className={classes.filtersToggle}
        leftSection={<IconAdjustmentsHorizontal size={16} aria-hidden="true" />}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {active > 0
          ? t('transactions.filters.toggleCount', { count: active })
          : t('transactions.filters.toggle')}
      </Button>
      {/* Só se chega aqui pelo orçamento geral (FE-180), então fica à vista também no celular. */}
      {filters.budget && (
        <Button
          variant="light"
          size="compact-md"
          className={classes.budgetFilter}
          rightSection={<IconX size={14} aria-hidden="true" />}
          aria-label={t('transactions.filters.removeGeneralBudget')}
          onClick={() => onChange('budget', null)}
        >
          {t('transactions.filters.generalBudget')}
        </Button>
      )}
      <MultiSelect
        className={classes.collapsible}
        aria-label={t('transactions.filters.accounts')}
        placeholder={filters.account_id.length ? undefined : t('transactions.filters.accounts')}
        data={accountOptions}
        value={filters.account_id}
        onChange={(value) => onChange('account_id', value)}
        clearable
        searchable
      />
      <MultiSelect
        className={classes.collapsible}
        aria-label={t('transactions.filters.categories')}
        placeholder={filters.category_id.length ? undefined : t('transactions.filters.categories')}
        data={categoryOptions}
        value={filters.category_id}
        onChange={(value) => onChange('category_id', value)}
        clearable
        searchable
      />
      <Select
        className={classes.collapsible}
        aria-label={t('transactions.filters.type')}
        placeholder={t('transactions.filters.type')}
        clearable
        data={[
          { value: 'expense', label: t('transactions.filters.expense') },
          { value: 'income', label: t('transactions.filters.income') },
        ]}
        value={filters.type}
        onChange={(value) =>
          onChange('type', value === 'expense' || value === 'income' ? value : null)
        }
      />
      <Select
        className={classes.collapsible}
        aria-label={t('transactions.filters.person')}
        placeholder={t('transactions.filters.person')}
        clearable
        data={(people ?? []).filter((p) => !p.is_self).map((p) => ({ value: p.id, label: p.name }))}
        value={filters.person_id}
        onChange={(value) => onChange('person_id', value || null)}
      />
      {history ? (
        <>
          <PeriodField
            className={classes.collapsible}
            label={t('search.from')}
            value={filters.from ?? null}
            onChange={(value) => onChange('from', value)}
          />
          <PeriodField
            className={classes.collapsible}
            label={t('search.to')}
            value={filters.to ?? null}
            onChange={(value) => onChange('to', value)}
            error={invalidPeriod(filters) ? t('search.invalidPeriod') : undefined}
          />
        </>
      ) : (
        <Select
          className={classes.collapsible}
          aria-label={t('transactions.filters.installments')}
          placeholder={t('transactions.filters.installments')}
          clearable
          data={[
            { value: 'only', label: t('transactions.filters.onlyInstallments') },
            { value: 'exclude', label: t('transactions.filters.excludeInstallments') },
          ]}
          value={filters.installments}
          onChange={(value) =>
            onChange('installments', value === 'only' || value === 'exclude' ? value : null)
          }
        />
      )}
      <Group gap="sm" wrap="nowrap" className={`${classes.filterEnd} ${classes.collapsible}`}>
        {!history && (
          <Switch
            label={t('transactions.filters.pendingOnly')}
            checked={filters.pending_only}
            onChange={(event) => onChange('pending_only', event.currentTarget.checked)}
          />
        )}
        {(history ? active > 0 : hasFilters(filters)) && (
          <Button variant="subtle" size="compact-sm" onClick={onClear}>
            {t('transactions.filters.clear')}
          </Button>
        )}
      </Group>
    </div>
  );
}
