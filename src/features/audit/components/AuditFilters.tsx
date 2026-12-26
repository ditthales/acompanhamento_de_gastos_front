import { Button, Select } from '@mantine/core';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useState } from 'react';
import { PeriodField } from '@/features/transactions/components/PeriodField';
import { t } from '@/i18n/pt-BR';
import {
  activeAuditFilters,
  AUDIT_SOURCES,
  AUDIT_TYPE_KEYS,
  invalidAuditPeriod,
  type AuditFilters as Filters,
} from '../lib/audit-filters';
import classes from './Audit.module.css';

export interface AuditFiltersProps {
  filters: Filters;
  /** Quem já apareceu no histórico. Com uma pessoa só, não há o que escolher. */
  users: readonly { id: string; name: string }[];
  onChange: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  onClear: () => void;
}

/** Quem, origem, tipo e período. No celular, atrás de "Filtros", como na lista de lançamentos. */
export function AuditFilters({ filters, users, onChange, onClear }: AuditFiltersProps) {
  const [open, setOpen] = useState(false);
  const active = activeAuditFilters(filters);
  return (
    <div
      role="group"
      aria-label={t('audit.filters.label')}
      className={classes.filters}
      data-open={open || undefined}
    >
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
      {(users.length > 1 || filters.user_id !== null) && (
        <Select
          className={classes.collapsible}
          aria-label={t('audit.filters.user')}
          placeholder={t('audit.filters.user')}
          clearable
          data={users.map((user) => ({ value: user.id, label: user.name }))}
          value={filters.user_id}
          onChange={(value) => onChange('user_id', value)}
        />
      )}
      {/* De um item só, o tipo já está dito. */}
      {filters.row_id === null && (
        <Select
          className={classes.collapsible}
          aria-label={t('audit.filters.type')}
          placeholder={t('audit.filters.type')}
          clearable
          data={AUDIT_TYPE_KEYS.map((key) => ({ value: key, label: t(`audit.subjects.${key}`) }))}
          value={filters.type}
          onChange={(value) => onChange('type', AUDIT_TYPE_KEYS.find((k) => k === value) ?? null)}
        />
      )}
      <Select
        className={classes.collapsible}
        aria-label={t('audit.filters.source')}
        placeholder={t('audit.filters.source')}
        clearable
        data={AUDIT_SOURCES.map((key) => ({ value: key, label: t(`audit.sources.${key}`) }))}
        value={filters.source}
        onChange={(value) => onChange('source', AUDIT_SOURCES.find((s) => s === value) ?? null)}
      />
      <PeriodField
        className={classes.collapsible}
        label={t('audit.filters.from')}
        value={filters.from}
        onChange={(value) => onChange('from', value)}
      />
      <PeriodField
        className={classes.collapsible}
        label={t('audit.filters.to')}
        value={filters.to}
        onChange={(value) => onChange('to', value)}
        error={invalidAuditPeriod(filters) ? t('search.invalidPeriod') : undefined}
      />
      {active > 0 && (
        <Button
          variant="subtle"
          size="compact-sm"
          className={`${classes.clear} ${classes.collapsible}`}
          onClick={onClear}
        >
          {t('transactions.filters.clear')}
        </Button>
      )}
    </div>
  );
}
