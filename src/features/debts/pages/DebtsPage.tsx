import { Stack, Text, Title } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import { Link } from 'react-router';
import people from '@/features/people/components/CycleBalance.module.css';
import { absMoney } from '@/features/people/balance';
import { t } from '@/i18n/pt-BR';
import { debtDirection } from '../components/DebtPhrase';
import classes from '../components/Debts.module.css';
import { useDebts } from '../hooks/useDebts';
import type { Debt } from '../types';
import { DebtsError, DebtsLoading, DebtView, NoDebts } from './DebtPage';

/**
 * `/o-que-devo` (FE-143): o que devo a quem me convidou para ver a minha conta. Com uma só, ela abre
 * direto; com várias, primeiro a lista.
 */
export function DebtsPage() {
  const debts = useDebts();
  if (debts.isError && !debts.data) {
    return <DebtsError error={debts.error} onRetry={() => void debts.refetch()} />;
  }
  if (!debts.data) return <DebtsLoading />;
  if (debts.data.length === 0) return <NoDebts />;
  if (debts.data.length === 1) return <DebtView personId={debts.data[0]!.person_id} />;
  return (
    <Stack gap="lg">
      <Title order={1} size="h2">
        {t('debts.title')}
      </Title>
      <ul className={people.list} aria-label={t('debts.title')}>
        {debts.data.map((debt) => (
          <DebtLink key={debt.person_id} debt={debt} />
        ))}
      </ul>
    </Stack>
  );
}

function DebtLink({ debt }: { debt: Debt }) {
  const { person_id, owner_name: owner, workspace_name, total_balance_cents, current_cycle } = debt;
  const direction = debtDirection(total_balance_cents);
  return (
    <li className={people.cycle} data-direction={direction}>
      <Link to={`/o-que-devo/${encodeURIComponent(person_id)}`} className={classes.link}>
        <span className={classes.who}>
          <span className={classes.owner}>{owner}</span>{' '}
          <Text span size="sm" c="dimmed">
            {t('debts.workspace', { workspace: workspace_name })}
          </Text>
        </span>{' '}
        <span className={people.figure} data-balance>
          <span className={people.figureLabel}>{t(`debts.cycle.${direction}`, { owner })} </span>
          <span className={people.balance}>{absMoney(total_balance_cents)}</span>{' '}
          {current_cycle && current_cycle.balance_cents !== total_balance_cents && (
            <span className={people.figureLabel}>
              {t('debts.inCycle', {
                amount: absMoney(current_cycle.balance_cents),
                cycle: current_cycle.label,
              })}
            </span>
          )}
        </span>
        <IconChevronRight size={18} aria-hidden="true" className={classes.chevron} />
      </Link>
    </li>
  );
}
