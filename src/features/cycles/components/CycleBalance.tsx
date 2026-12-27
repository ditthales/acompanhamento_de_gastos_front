import { Skeleton, Text } from '@mantine/core';
import { MoneyText } from '@/components/MoneyText';
import { t } from '@/i18n/pt-BR';
import { useCycleSummary } from '../api';
import { useSeen } from '../hooks/useSeen';

/**
 * Saldo projetado de um ciclo na lista (FE-030). Só consulta o resumo (BE-058) quando a linha
 * aparece na tela, para a lista não disparar uma chamada por ciclo de uma vez.
 */
export function CycleBalance({ cycleId, label }: { cycleId: string; label: string }) {
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const summary = useCycleSummary(cycleId, { enabled: seen });

  let content;
  if (summary.data) {
    content = (
      <MoneyText
        cents={summary.data.projected_balance_cents}
        tone="auto"
        fw={600}
        style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
      />
    );
  } else if (summary.isLoadingError) {
    content = (
      <Text span size="sm" c="dimmed">
        {t('cycles.list.balanceError')}
      </Text>
    );
  } else {
    content = (
      <Skeleton
        height={14}
        width={88}
        display="inline-block"
        role="status"
        aria-label={t('cycles.list.balanceLoading', { label })}
      />
    );
  }

  return <span ref={ref}>{content}</span>;
}
