import { Button, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { absMoney, balanceDirection } from '@/features/people/balance';
import { agreementTotal, expectedCents } from '@/features/settlements/lib/agreement';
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
  /** Combinar quanto ela paga no ciclo (FE-083). Ausente para `viewer`. */
  onAgree?: () => void;
  onRemoveAgreement?: () => void;
}

/**
 * O que uma pessoa deve neste ciclo e, separado, o que ficou de ciclos anteriores (FE-043). Se sou eu
 * quem deve, o botão é "Pagar" (FE-080). Com valor combinado (FE-083), a linha dele mostra quanto
 * conta neste ciclo.
 */
export function PersonReceivableCard({
  person,
  archived,
  readOnly,
  onSettle,
  onAgree,
  onRemoveAgreement,
}: PersonReceivableCardProps) {
  const { name, balance_cents, previous_balance_cents: previous } = person;
  const direction = balanceDirection(balance_cents);
  const iOwe = direction === 'i_owe';
  // Saldo zero ou negativo não tem o que combinar, e um combinado guardado não tem efeito.
  const agreed = expectedCents(person) > 0 ? person.agreed_cents : null;
  const canAgree = onAgree && !archived && !readOnly && balance_cents > 0;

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
      {agreed !== null && (
        <div className={classes.agreement}>
          <span>
            <strong>
              {t('dashboard.people.agreed', {
                agreed: formatMoney(agreed),
                total: formatMoney(agreementTotal(person)),
              })}
            </strong>
            {person.settled_cents > 0 && person.pending_cents > 0 && (
              <span className={classes.missing}>
                {t('dashboard.people.agreedMissing', {
                  amount: formatMoney(person.pending_cents),
                })}
              </span>
            )}
          </span>
          {!readOnly && (
            <span className={classes.agreementActions}>
              {onAgree && !archived && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  aria-label={t('dashboard.people.editAgreementWith', { name })}
                  onClick={onAgree}
                >
                  {t('dashboard.people.editAgreement')}
                </Button>
              )}
              {onRemoveAgreement && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="gray"
                  aria-label={t('dashboard.people.removeAgreementWith', { name })}
                  onClick={onRemoveAgreement}
                >
                  {t('dashboard.people.removeAgreement')}
                </Button>
              )}
            </span>
          )}
        </div>
      )}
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
        {canAgree && agreed === null && (
          <Button
            size="xs"
            variant="subtle"
            aria-label={t('dashboard.people.agreeWith', { name })}
            onClick={onAgree}
          >
            {t('dashboard.people.agree')}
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
