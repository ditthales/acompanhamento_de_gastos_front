import { Avatar, Tooltip, VisuallyHidden } from '@mantine/core';
import { IconRepeat } from '@tabler/icons-react';
import { Link } from 'react-router';
import { CategoryChip } from '@/components/CategoryChip';
import { MoneyText } from '@/components/MoneyText';
import type { Category } from '@/features/categories/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { installmentLabel } from '@/lib/installments';
import { formatMoney } from '@/lib/money';
import type { Transaction } from '../types';
import { HighlightedText } from './HighlightedText';
import classes from './Transactions.module.css';

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : name.slice(0, 2);
  return letters.toUpperCase();
}

export interface TransactionRowProps {
  transaction: Transaction;
  category: Category | null;
  /** Nome da conta, só na visão "Lista" (na "Por conta" o grupo já diz). */
  accountName?: string;
  /** Nome de quem pagou, quando não fui eu (FE-081). */
  payerName?: string;
  /** Nome de quem me paga a receita ou recebe a despesa (FE-127). */
  counterpartyName?: string;
  /** Abre a edição (FE-053). */
  editHref: string;
  /**
   * Coluna do selo "Pendente"/"Pago" (FE-054). Com `null`, reserva o espaço vazio (lançamento de
   * cartão), para as colunas dos blocos ficarem alinhadas.
   */
  settle?: React.ReactNode;
  /** O texto da busca, marcado na descrição (FE-120). */
  highlight?: string;
}

/**
 * Uma linha da fatura (FE-050): data, descrição com `6/10` e ícone de recorrente, chip da
 * categoria, valor (estorno em vermelho com sinal), "meu R$ x" quando há divisão e as iniciais de
 * quem tem parte. A linha inteira é um link para editar.
 */
export function TransactionRow({
  transaction: tx,
  category,
  accountName,
  payerName,
  counterpartyName,
  editHref,
  settle,
  highlight = '',
}: TransactionRowProps) {
  const installment =
    tx.installment_number !== null && tx.installments_count !== null
      ? installmentLabel(tx.installment_number, tx.installments_count)
      : null;
  const shared = tx.shares.length > 0;
  const person =
    payerName !== undefined
      ? t('transactions.list.paidBy', { name: payerName })
      : counterpartyName !== undefined
        ? t(tx.type === 'income' ? 'transactions.list.from' : 'transactions.list.to', {
            name: counterpartyName,
          })
        : undefined;

  return (
    <li className={classes.row} data-settle={settle !== undefined || undefined}>
      <Link
        to={editHref}
        className={classes.rowLink}
        data-list={accountName !== undefined || undefined}
      >
        <span className={classes.date}>{formatDate(tx.occurred_on).slice(0, 5)}</span>
        <span className={classes.description} data-payer={person !== undefined || undefined}>
          <span className={classes.descriptionText}>
            <HighlightedText text={tx.description} query={highlight} />
          </span>
          {installment && (
            <span className={classes.installment}>
              <VisuallyHidden>{t('transactions.list.installment')} </VisuallyHidden>
              {installment}
            </span>
          )}
          {tx.recurring_template_id && (
            <Tooltip label={t('transactions.list.recurring')} withinPortal>
              <span className={classes.recurring}>
                <IconRepeat size={14} stroke={1.75} aria-hidden="true" />
                <VisuallyHidden>{t('transactions.list.recurring')}</VisuallyHidden>
              </span>
            </Tooltip>
          )}
          {person !== undefined && <span className={classes.payer}>{person}</span>}
        </span>
        <span className={classes.meta}>
          {accountName !== undefined && <span className={classes.account}>{accountName}</span>}
          <span className={classes.category}>
            {category ? (
              <CategoryChip category={category} />
            ) : tx.category_id === null ? (
              <CategoryChip
                category={{ code: null, name: t('transactions.filters.noCategory'), color: null }}
              />
            ) : null}
          </span>
          <span className={classes.people}>
            {shared && (
              <>
                <Avatar.Group spacing={6} aria-hidden="true">
                  {tx.shares.map((s) => (
                    <Avatar key={s.person_id} name={s.person_name} color="initials" size={24}>
                      {initials(s.person_name)}
                    </Avatar>
                  ))}
                </Avatar.Group>
                <VisuallyHidden>
                  {t('transactions.list.shares', {
                    names: tx.shares.map((s) => s.person_name).join(', '),
                  })}
                </VisuallyHidden>
              </>
            )}
          </span>
        </span>
        <span className={classes.amount}>
          <MoneyText cents={tx.amount_cents} tone="auto" income={tx.type === 'income'} fw={500} />
          {shared && (
            <span className={classes.mine}>
              {t('transactions.list.mine', { value: formatMoney(tx.my_amount_cents) })}
            </span>
          )}
        </span>
      </Link>
      {settle !== undefined && <span className={classes.settleCell}>{settle}</span>}
    </li>
  );
}
