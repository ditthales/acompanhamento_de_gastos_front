import {
  Loader,
  Select,
  type ComboboxItem,
  type ComboboxItemGroup,
  type SelectProps,
} from '@mantine/core';
import { useMemo } from 'react';
import { useAccounts } from '@/features/accounts/api';
import type { Account, AccountKind } from '@/features/accounts/types';
import { t, type MessageKey } from '@/i18n/pt-BR';

export interface AccountPickerProps extends Omit<SelectProps, 'data' | 'value' | 'onChange'> {
  value: string | null;
  onChange: (id: string | null, account: Account | null) => void;
  /** Só estes tipos (ex.: `['credit_card', 'loan']` no parcelamento). */
  kinds?: AccountKind[];
}

const GROUPS: { label: MessageKey; kinds: AccountKind[] }[] = [
  { label: 'components.accountPicker.groups.cards', kinds: ['credit_card'] },
  { label: 'components.accountPicker.groups.accounts', kinds: ['checking', 'cash'] },
  { label: 'components.accountPicker.groups.loans', kinds: ['loan'] },
  { label: 'components.accountPicker.groups.other', kinds: ['other'] },
];

/** Contas ativas agrupadas por tipo: Cartões, Contas, Empréstimos e Outros (BE-030). */
export function AccountPicker({
  value,
  onChange,
  kinds,
  label = t('components.accountPicker.label'),
  placeholder = t('components.accountPicker.placeholder'),
  error,
  ...props
}: AccountPickerProps) {
  const query = useAccounts();
  const accounts = useMemo(
    () =>
      (query.data ?? []).filter(
        (a) => a.archived_at === null && (!kinds || kinds.includes(a.kind)),
      ),
    [query.data, kinds],
  );
  const data = useMemo<ComboboxItemGroup<ComboboxItem>[]>(
    () =>
      GROUPS.map((g) => ({
        group: t(g.label),
        items: accounts
          .filter((a) => g.kinds.includes(a.kind))
          .map((a) => ({ value: a.id, label: a.name })),
      })).filter((g) => g.items.length > 0),
    [accounts],
  );

  return (
    <Select
      {...props}
      label={label}
      placeholder={placeholder}
      data={data}
      value={value}
      onChange={(id) => onChange(id, accounts.find((a) => a.id === id) ?? null)}
      searchable
      nothingFoundMessage={t('components.accountPicker.empty')}
      error={error ?? (query.isError ? t('components.loadError') : undefined)}
      rightSection={query.isPending ? <Loader size={14} /> : undefined}
    />
  );
}
