import { UnstyledButton, VisuallyHidden } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { settledWithPerson } from '../lib/settled';
import type { Transaction } from '../types';
import classes from './Transactions.module.css';

export interface SettleBadgeProps {
  transaction: Transaction;
  /** Hoje no fuso do usuário (`YYYY-MM-DD`), para saber o que venceu. */
  today: string;
  /** Pode marcar (editor e ciclo não fechado). Sem isso, o selo é só leitura. */
  canSettle: boolean;
  onToggle: (transaction: Transaction, settled: boolean) => void;
}

/**
 * O `pg` da planilha numa linha fora de cartão (FE-054): selo "Pendente"/"Pago" (ou "Recebido",
 * em receita) que alterna ao clicar, com o vencimento ao lado. Vencido e pendente fica em vermelho.
 * Quitado por um acerto com a pessoa (FE-127) é só leitura: o que se desfaz é o acerto.
 */
export function SettleBadge({ transaction: tx, today, canSettle, onToggle }: SettleBadgeProps) {
  const settled = tx.is_settled;
  const overdue = !settled && tx.due_date !== null && tx.due_date < today;
  const status = settled
    ? t(tx.type === 'income' ? 'transactions.settle.received' : 'transactions.settle.paid')
    : t('transactions.settle.pending');
  const content = (
    <>
      {settled && <IconCheck size={12} stroke={2.5} aria-hidden="true" />}
      {status}
      <VisuallyHidden>: {tx.description}</VisuallyHidden>
    </>
  );

  return (
    <span className={classes.settle} data-overdue={overdue || undefined}>
      {canSettle && !settledWithPerson(tx) ? (
        <UnstyledButton
          className={classes.settleBadge}
          data-settled={settled || undefined}
          aria-pressed={settled}
          onClick={() => onToggle(tx, !settled)}
        >
          {content}
        </UnstyledButton>
      ) : (
        <span className={classes.settleBadge} data-settled={settled || undefined}>
          {content}
        </span>
      )}
      {tx.due_date && !settled && (
        <span className={classes.settleDue}>
          {t(overdue ? 'transactions.settle.overdue' : 'transactions.settle.due', {
            date: formatDate(tx.due_date).slice(0, 5),
          })}
        </span>
      )}
    </span>
  );
}
