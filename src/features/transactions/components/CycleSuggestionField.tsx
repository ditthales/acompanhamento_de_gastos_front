import { Button, Group, Select, Text } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useRecentCycles } from '@/features/cycles/api';
import type { CycleSuggestion } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';

export interface CycleSuggestionFieldProps {
  value: string;
  onChange: (cycleId: string) => void;
  suggestion: CycleSuggestion | undefined;
  /** O usuário escolheu o ciclo à mão: o motivo da sugestão sai de cena. */
  manual: boolean;
  onCreateCycle: (referenceMonth: string) => void;
  error?: string;
  disabled?: boolean;
}

/**
 * Ciclo do lançamento (FE-051): vem da sugestão do servidor (BE-051) e mostra o motivo quando a
 * compra vai para outro ciclo ("compra após o fechamento do cartão…"). Sem ciclo para a data,
 * oferece "Criar ciclo" com o mês preenchido (FE-031). O usuário pode trocar.
 */
export function CycleSuggestionField({
  value,
  onChange,
  suggestion,
  manual,
  onCreateCycle,
  error,
  disabled,
}: CycleSuggestionFieldProps) {
  const cycles = useRecentCycles().data ?? [];
  const data = cycles
    .filter((c) => c.status !== 'closed' || c.id === value)
    .map((c) => ({ value: c.id, label: c.label }));

  let hint = null;
  if (suggestion && !manual) {
    if (suggestion.cycle === null) {
      hint = (
        <Group gap="xs" mt={4} wrap="wrap">
          <Text size="sm" c="orange.9">
            {t('transactions.form.noCycle', { month: formatMonth(suggestion.reference_month) })}
          </Text>
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<IconPlus size={14} aria-hidden="true" />}
            onClick={() => onCreateCycle(suggestion.reference_month)}
          >
            {t('transactions.form.createCycle')}
          </Button>
        </Group>
      );
    } else if (suggestion.reason === 'after_card_closing') {
      hint = (
        <Text size="sm" c="dimmed" mt={4} aria-live="polite">
          {t('transactions.form.reasons.after_card_closing', { label: suggestion.cycle.label })}
        </Text>
      );
    }
  }

  return (
    <div>
      <Select
        // Sem ciclo, o Select do Mantine manteria o rótulo antigo no campo: remonta vazio.
        key={value ? 'cycle' : 'empty'}
        label={t('transactions.form.cycle')}
        placeholder={t('transactions.form.cyclePlaceholder')}
        data={data}
        value={value || null}
        onChange={(id) => onChange(id ?? '')}
        allowDeselect={false}
        error={error}
        disabled={disabled}
        required
      />
      {hint}
    </div>
  );
}
