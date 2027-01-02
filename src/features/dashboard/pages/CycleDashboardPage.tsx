import { Button, Stack, Text, Title } from '@mantine/core';
import { IconPrinter } from '@tabler/icons-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { CycleBudgets } from '@/features/budgets/components/CycleBudgets';
import { useCycle } from '@/features/cycles/api';
import { CyclePdfDialog } from '@/features/cycles/components/CyclePdfDialog';
import { PasskeyInvite } from '@/features/passkeys/components/PasskeyInvite';
import { WaitingNotice } from '@/features/transactions/components/WaitingTransactions';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { cycleBadge, formatDate } from '@/lib/dates';
import { CategoryCharts } from '../components/CategoryCharts';
import { Checklist } from '../components/Checklist';
import { DueNotice } from '../components/DueNotice';
import { InstallInvite } from '../components/InstallInvite';
import { PeopleReceivables } from '../components/PeopleReceivables';
import { RenewalsNotice } from '../components/RenewalsNotice';
import { SummaryCards } from '../components/SummaryCards';
import classes from './CycleDashboardPage.module.css';

/**
 * Painel do ciclo (`/ciclos/:cycleId`, FE-040): a tela principal, com o que na planilha ficava à
 * direita da aba mensal. O `CycleOutlet` já esperou o ciclo carregar (e trata 404 e a faixa de
 * ciclo fechado). Resumo (FE-040), checklist (FE-041), orçamentos (FE-091), gastos por categoria (FE-042) e a receber por
 * pessoa (FE-043). "PDF do ciclo" (FE-179) fica na linha do período no celular, para o nome ter a largura toda.
 */
export function CycleDashboardPage() {
  const { cycleId } = useParams();
  const cycle = useCycle(cycleId).data;
  const openCycle = useCycle(useWorkspace().data?.open_cycle_id).data;
  const [printing, setPrinting] = useState(false);
  if (!cycle || !cycleId) return null;

  return (
    <Stack gap="lg">
      <header className={classes.header}>
        <Title order={1} size="h2" className={classes.name}>
          {cycle.label}
        </Title>
        <Text size="sm" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {t('dashboard.period', {
            start: formatDate(cycle.start_date),
            end: formatDate(cycle.end_date),
          })}
        </Text>
        <Button
          variant="default"
          size="xs"
          className={classes.pdf}
          leftSection={<IconPrinter size={16} aria-hidden="true" />}
          onClick={() => setPrinting(true)}
        >
          {t('cycles.pdf.action')}
        </Button>
      </header>
      <CyclePdfDialog
        opened={printing}
        cycle={cycle}
        kind={cycleBadge(cycle, openCycle)}
        onClose={() => setPrinting(false)}
      />

      <WaitingNotice to={`/ciclos/${encodeURIComponent(cycleId)}/lancamentos`} />
      <DueNotice cycleId={cycleId} />
      {cycle.status !== 'closed' && <RenewalsNotice />}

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
