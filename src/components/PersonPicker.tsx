import { Loader, Select, type SelectProps } from '@mantine/core';
import { useMemo } from 'react';
import { usePeople } from '@/features/people/api';
import type { Person } from '@/features/people/types';
import { t } from '@/i18n/pt-BR';

export interface PersonPickerProps extends Omit<SelectProps, 'data' | 'value' | 'onChange'> {
  value: string | null;
  onChange: (id: string | null, person: Person | null) => void;
  /** Sem a pessoa "eu", quando o contexto pede "outras pessoas" (acerto, "Tudo de…"). */
  excludeSelf?: boolean;
  /** Só oferece esta pessoa (e a que já está escolhida): a divisão do que ela pagou (FE-081). */
  onlyId?: string;
  /** Não oferece estas pessoas: as que já estão ligadas a uma conta (FE-141). */
  excludeIds?: readonly string[];
}

/** Pessoas ativas (BE-023). "Eu" aparece como "Ana (eu)", ou some com `excludeSelf`. */
export function PersonPicker({
  value,
  onChange,
  excludeSelf = false,
  onlyId,
  excludeIds,
  label = t('components.personPicker.label'),
  placeholder = t('components.personPicker.placeholder'),
  error,
  ...props
}: PersonPickerProps) {
  const query = usePeople();
  const people = useMemo(
    () =>
      (query.data ?? []).filter(
        (p) =>
          p.archived_at === null &&
          !(excludeSelf && p.is_self) &&
          !excludeIds?.includes(p.id) &&
          (onlyId === undefined || p.id === onlyId || p.id === value),
      ),
    [query.data, excludeSelf, onlyId, excludeIds, value],
  );
  const data = people.map((p) => ({
    value: p.id,
    label: p.is_self ? t('components.personPicker.self', { name: p.name }) : p.name,
  }));

  return (
    <Select
      {...props}
      label={label}
      placeholder={placeholder}
      data={data}
      value={value}
      onChange={(id) => onChange(id, people.find((p) => p.id === id) ?? null)}
      searchable
      nothingFoundMessage={t('components.personPicker.empty')}
      error={error ?? (query.isLoadingError ? t('components.loadError') : undefined)}
      rightSection={query.isPending ? <Loader size={14} /> : undefined}
    />
  );
}
