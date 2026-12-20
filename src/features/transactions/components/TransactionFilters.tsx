import { Button, Group, MultiSelect, Select, Switch, TextInput } from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconAdjustmentsHorizontal, IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import type { Account } from '@/features/accounts/types';
import { useCategories } from '@/features/categories/api';
import { categoryTree } from '@/features/categories/tree';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { activeCount, hasFilters, type TransactionFilters as Filters } from '../lib/filters';
import classes from './Transactions.module.css';

export interface TransactionFiltersProps {
  filters: Filters;
  accounts: readonly Account[];
  onChange: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  onClear: () => void;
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
}: TransactionFiltersProps) {
  const categories = useCategories().data;
  const people = usePeople().data;
  // O texto digitado fica aqui; a URL (e a consulta) só muda depois da pausa.
  const [text, setText] = useState(filters.q);
  const [lastQ, setLastQ] = useState(filters.q);
  if (filters.q !== lastQ) {
    // A URL mudou por fora (ex.: "Limpar filtros" ou voltar no navegador).
    setLastQ(filters.q);
    if (filters.q !== text.trim()) setText(filters.q);
  }
  // No celular, só a busca fica à mostra; o resto abre em "Filtros".
  const [open, setOpen] = useState(false);
  const active = activeCount(filters);
  const search = useDebouncedCallback((value: string) => onChange('q', value.trim()), 300);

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
    >
      <TextInput
        className={classes.search}
        type="search"
        aria-label={t('transactions.filters.search')}
        placeholder={t('transactions.filters.search')}
        leftSection={<IconSearch size={16} aria-hidden="true" />}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value);
          search(event.currentTarget.value);
        }}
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
      <Group gap="sm" wrap="nowrap" className={`${classes.filterEnd} ${classes.collapsible}`}>
        <Switch
          label={t('transactions.filters.pendingOnly')}
          checked={filters.pending_only}
          onChange={(event) => onChange('pending_only', event.currentTarget.checked)}
        />
        {hasFilters(filters) && (
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => {
              setText('');
              onClear();
            }}
          >
            {t('transactions.filters.clear')}
          </Button>
        )}
      </Group>
    </div>
  );
}
