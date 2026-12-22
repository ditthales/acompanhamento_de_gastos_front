import { Button, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { absMoney, balanceDirection } from '@/features/people/balance';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { CyclePersonBalance } from '../hooks/useCyclePeopleBalances';
import classes from './PeopleReceivables.module.css';

export interface PersonReceivableCardProps {
  person: CyclePersonBalance;
  /** Arquivada com saldo continua no painel, mas a API não aceita acerto com ela. */
  archived: boolean;
  /** Ciclo fechado: o botão aparece desabilitado (`409 CYCLE_CLOSED`). */
  readOnly: boolean;
  /** Sem ele (`viewer`), o cartão é só leitura. */
  onSettle?: () => void;
}

/**
 * O que uma pessoa deve neste ciclo e, separado, o que ficou de ciclos anteriores (FE-043). Se sou eu
 * quem deve, o botão é "Pagar" (FE-080).
 */
export function PersonReceivableCard({
  person,
  archived,
  readOnly,
  onSettle,
}: PersonReceivableCardProps) {
  const { name, balance_cents, previous_balance_cents: previous } = person;
  const direction = balanceDirection(balance_cents);
  const iOwe = direction === 'i_owe';

  return (
    <li className={classes.card} data-direction={direction}>
      <Title order={3} size="h5">
        {name}
      </Title>
      <p className={classes.current}>
        <span className={classes.label}>{t(`dashboard.people.current.${direction}`)} </span>
        <span className={classes.amount}>{absMoney(balance_cents)}</span>
      </p>
      <Text size="sm" c="dimmed" className={classes.detail}>
        {t('dashboard.people.detail', {
          owed: formatMoney(person.owed_cents),
          settled: formatMoney(person.settled_cents),
        })}
      </Text>
      {previous !== 0 && (
        <p className={classes.previous}>
          <span>
            {t(previous < 0 ? 'dashboard.people.previousIOwe' : 'dashboard.people.previous')}{' '}
          </span>
          <span className={classes.previousAmount}>{absMoney(previous)}</span>
        </p>
      )}
      <div className={classes.actions}>
        {onSettle && !archived && (
          <Button
            size="xs"
            variant="light"
            disabled={readOnly}
            aria-label={t(iOwe ? 'dashboard.people.payTo' : 'dashboard.people.settleWith', {
              name,
            })}
            onClick={onSettle}
          >
            {t(iOwe ? 'dashboard.people.pay' : 'settlements.action')}
          </Button>
        )}
        <Button
          component={Link}
          to={`/pessoas/${encodeURIComponent(person.person_id)}`}
          size="xs"
          variant="subtle"
          aria-label={t('dashboard.people.statementOf', { name })}
        >
          {t('dashboard.people.statement')}
        </Button>
        {onSettle && archived && (
          <Text size="xs" c="dimmed">
            {t('dashboard.people.archivedHint')}
          </Text>
        )}
      </div>
    </li>
  );
}
