import { Button, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import {
  absMoney,
  balanceDirection,
  balanceLineLabel,
  balanceLines,
  linkedCycles,
} from '@/features/people/balance';
import { usePersonBalances } from '@/features/people/hooks/usePersonBalances';
import { agreementTotal, expectedCents } from '@/features/settlements/lib/agreement';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { CyclePersonBalance } from '../hooks/useCyclePeopleBalances';
import classes from './PeopleReceivables.module.css';

export interface PersonReceivableCardProps {
  cycleId: string;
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
 * O que uma pessoa deve neste ciclo, as linhas que somam esse valor (FE-084) e, separado, o que ficou
 * de ciclos anteriores ainda abertos (FE-043). O valor inclui o previsto, como o checklist. Se sou eu
 * quem deve, o botão é "Pagar" (FE-080). Com valor combinado (FE-083), a linha dele mostra quanto
 * conta neste ciclo.
 */
export function PersonReceivableCard({
  cycleId,
  person,
  archived,
  readOnly,
  onSettle,
  onAgree,
  onRemoveAgreement,
}: PersonReceivableCardProps) {
  const { name, balance_cents } = person;
  const expected = expectedCents(person);
  const direction = balanceDirection(expected);
  const lines = balanceLines(person);
  // O previsto ainda faz parte do saldo anterior: sai dele para o mesmo valor não aparecer duas vezes.
  const previous = person.previous_balance_cents - person.forecast_in_cents;
  // Só quem tem valor de outro ciclo precisa do extrato, que diz qual ciclo é.
  const hasLinks =
    person.carried_in_cents !== 0 ||
    person.carried_out_cents !== 0 ||
    person.forecast_in_cents !== 0;
  const statement = usePersonBalances(hasLinks ? person.person_id : undefined).data;
  const linked = linkedCycles(statement?.cycles ?? [], cycleId);
  const transferred = expected === 0 && person.carried_out_cents !== 0;
  const iOwe = direction === 'i_owe';
  // Saldo zero ou negativo não tem o que combinar, e um combinado guardado não tem efeito.
  const agreed = expected > 0 ? person.agreed_cents : null;
  const canAgree = onAgree && !archived && !readOnly && balance_cents > 0;

  return (
    <li className={classes.card} data-direction={direction}>
      <Title order={3} size="h5">
        {name}
      </Title>
      <p className={classes.current}>
        <span className={classes.label}>
          {t(`dashboard.people.current.${transferred ? 'transferred' : direction}`)}{' '}
        </span>
        <span className={classes.amount}>{absMoney(expected)}</span>
      </p>
      {lines.length > 0 && (
        <ul className={classes.lines} aria-label={t('dashboard.people.linesOf', { name })}>
          {lines.map(({ kind, cents }) => (
            <li key={kind} className={classes.line} data-kind={kind}>
              <span>
                {balanceLineLabel(kind, name, linked)}
                {kind === 'forecast' && (
                  <span className={classes.canChange}> {t('people.balanceLines.canChange')}</span>
                )}
              </span>{' '}
              <span className={classes.lineAmount}>{formatMoney(cents)}</span>
            </li>
          ))}
        </ul>
      )}
      {agreed !== null && (
        <div className={classes.agreement}>
          <span>
            <strong>
              {t('dashboard.people.agreed', {
                agreed: formatMoney(agreed),
                total: formatMoney(agreementTotal(person)),
              })}
            </strong>
            {person.received_cents > 0 && person.pending_cents > 0 && (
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
          to={`/pessoas/${encodeURIComponent(person.person_id)}?ciclo=${encodeURIComponent(cycleId)}`}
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
