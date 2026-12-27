import { UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';
import { CycleBadge } from '@/components/CycleBadge';
import { MoneyText } from '@/components/MoneyText';
import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import type { CycleBadgeKind } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import {
  absMoney,
  agreementText,
  balanceDirection,
  cycleAgreement,
  cycleAmount,
  cycleLineLabel,
  cycleLines,
  type BalanceLineKind,
  type LinkedCycles,
} from '../balance';
import classes from './CycleBalance.module.css';
import { CycleBalanceDetail } from './CycleBalanceDetail';

export interface CycleBalanceRowProps {
  person: PersonBalances['person'];
  cycle: PersonBalances['cycles'][number];
  badge: CycleBadgeKind;
  canEdit: boolean;
  /** Nomes dos ciclos de onde o saldo veio e para onde foi. */
  linked: LinkedCycles;
  /** É o ciclo da URL (`?ciclo=`): abre e recebe o foco. */
  focused: boolean;
  /** Fechou o ciclo da URL: o parâmetro sai, para o mesmo link poder abri-lo de novo. */
  onUnfocus: () => void;
}

/** O que cada lado paga já tem coluna; as outras parcelas aparecem abaixo do nome do ciclo. */
const NOTE_KINDS: BalanceLineKind[] = [
  'settled',
  'paidByMe',
  'carriedIn',
  'forecast',
  'carriedOut',
  'deferred',
];

/**
 * Um ciclo do extrato (FE-070): o que ela paga, o que eu pago (FE-127) e o que sobrou. A linha inteira
 * abre o detalhe, que só é buscado aí. Saldo em aberto ganha o filete na cor de quem deve. O que veio
 * de outro ciclo ou passou para ele fica escrito na própria linha (FE-084). Com valor combinado, o que
 * conta é ele, e o resto aparece no próximo ciclo (FE-163).
 */
export function CycleBalanceRow({
  person,
  cycle,
  badge,
  canEdit,
  linked,
  focused,
  onUnfocus,
}: CycleBalanceRowProps) {
  const [open, setOpen] = useState(focused);
  const [wasFocused, setWasFocused] = useState(focused);
  if (focused !== wasFocused) {
    setWasFocused(focused);
    if (focused) setOpen(true);
  }
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) button.current?.focus();
  }, [focused]);
  const detailId = useId();
  const amount = cycleAmount(cycle);
  const agreement = cycleAgreement(cycle);
  const direction = balanceDirection(amount);
  const transferred = direction === 'settled' && cycle.carried_out_cents !== 0;
  const notes = cycleLines(cycle).filter((line) => NOTE_KINDS.includes(line.kind));

  const toggle = () => {
    if (open && focused) onUnfocus();
    setOpen(!open);
  };

  return (
    <li className={classes.cycle} data-direction={direction}>
      <h2 className={classes.heading}>
        <UnstyledButton
          ref={button}
          className={classes.summary}
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={toggle}
        >
          <IconChevronDown
            className={classes.chevron}
            data-open={open || undefined}
            size={18}
            aria-hidden="true"
          />
          <span className={classes.label}>
            {cycle.label} <CycleBadge kind={badge} />
          </span>
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('people.statement.owed')} </span>
            <MoneyText cents={cycle.owed_cents} />
          </span>{' '}
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('people.statement.iPay')} </span>
            <MoneyText cents={cycle.i_owe_cents} />
          </span>{' '}
          <span className={classes.figure} data-balance>
            <span className={classes.figureLabel}>
              {transferred
                ? t('people.statement.transferred')
                : t(`people.balance.${direction}`)}{' '}
            </span>
            <span className={classes.balance}>{absMoney(amount)}</span>
          </span>
          {(agreement || notes.length > 0) && (
            <span className={classes.notes}>
              {agreement && (
                <span className={classes.note} data-kind="agreement">
                  {' '}
                  {t('people.agreement.label')}{' '}
                  <span className={classes.noteAmount}>{agreementText(agreement)}</span>
                  {agreement.missing !== null &&
                    `, ${t('people.agreement.missing', { amount: formatMoney(agreement.missing) })}`}
                </span>
              )}
              {notes.map(({ kind, cents }) => (
                <span key={kind} className={classes.note} data-kind={kind}>
                  {' '}
                  {cycleLineLabel(kind, person.name, linked)}{' '}
                  <span className={classes.noteAmount}>{formatMoney(cents)}</span>
                  {kind === 'forecast' && `, ${t('people.balanceLines.canChange')}`}
                </span>
              ))}
            </span>
          )}
        </UnstyledButton>
      </h2>
      {open && (
        <div id={detailId} className={classes.detail}>
          <CycleBalanceDetail person={person} cycle={cycle} canEdit={canEdit} linked={linked} />
        </div>
      )}
    </li>
  );
}
