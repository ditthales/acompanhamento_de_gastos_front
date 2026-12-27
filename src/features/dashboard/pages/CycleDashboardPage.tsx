import { Stack, Text, Title } from '@mantine/core';
import { useParams } from 'react-router';
import { CycleBudgets } from '@/features/budgets/components/CycleBudgets';
import { useCycle } from '@/features/cycles/api';
import { PasskeyInvite } from '@/features/passkeys/components/PasskeyInvite';
import { WaitingNotice } from '@/features/transactions/components/WaitingTransactions';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { CategoryCharts } from '../components/CategoryCharts';
import { Checklist } from '../components/Checklist';
import { DueNotice } from '../components/DueNotice';
import { InstallInvite } from '../components/InstallInvite';
import { PeopleReceivables } from '../components/PeopleReceivables';
import { SummaryCards } from '../components/SummaryCards';

/**
 * Painel do ciclo (`/ciclos/:cycleId`, FE-040): a tela principal, com o que na planilha ficava à
 * direita da aba mensal. O `CycleOutlet` já esperou o ciclo carregar (e trata 404 e a faixa de
 * ciclo fechado). Resumo (FE-040), checklist (FE-041), orçamentos (FE-091), gastos por categoria (FE-042) e a receber por
 * pessoa (FE-043).
 */
export function CycleDashboardPage() {
  const { cycleId } = useParams();
  const cycle = useCycle(cycleId).data;
  if (!cycle || !cycleId) return null;

  return (
    <Stack gap="lg">
      <Stack gap={2}>
        <Title order={1} size="h2">
          {cycle.label}
        </Title>
        <Text size="sm" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {t('dashboard.period', {
            start: formatDate(cycle.start_date),
            end: formatDate(cycle.end_date),
          })}
        </Text>
      </Stack>

      <WaitingNotice to={`/ciclos/${encodeURIComponent(cycleId)}/lancamentos`} />
      <DueNotice cycleId={cycleId} />

      <section aria-labelledby="summary-title">
        <Title order={2} size="h4" id="summary-title" mb="sm">
          {t('dashboard.summary.title')}
        </Title>
        <SummaryCards cycleId={cycleId} />
      </section>

      <PasskeyInvite>
        <InstallInvite />
      </PasskeyInvite>

      <Checklist
        cycleId={cycleId}
        readOnly={cycle.status === 'closed'}
        isCurrent={cycle.status === 'open'}
      />

      <CycleBudgets cycleId={cycleId} readOnly={cycle.status === 'closed'} />

      <CategoryCharts cycleId={cycleId} />

      <PeopleReceivables cycleId={cycleId} readOnly={cycle.status === 'closed'} />
    </Stack>
  );
}
