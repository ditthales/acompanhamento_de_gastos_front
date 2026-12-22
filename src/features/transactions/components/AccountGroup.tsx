import { Badge, Button, Text } from '@mantine/core';
import { MoneyText } from '@/components/MoneyText';
import type { ChecklistItem, Statement } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { formatDate } from '@/lib/dates';
import type { AccountGroup as Group } from '../lib/group-transactions';
import type { Transaction } from '../types';
import classes from './Transactions.module.css';

export type StatementItem = Extract<ChecklistItem, { item_kind: 'statement' }>;
export type TransactionItem = Extract<ChecklistItem, { item_kind: 'transaction' }>;

/** Um lançamento fora de cartão no formato do checklist, para o selo do FE-054. */
export const transactionItem = (tx: Transaction): TransactionItem => ({
  item_kind: 'transaction',
  item_id: tx.id,
  label: tx.description,
  type: tx.type,
  due_date: tx.due_date,
  amount_cents: tx.amount_cents,
  pending_cents: tx.is_settled ? 0 : tx.amount_cents,
  is_settled: tx.is_settled,
  account_id: tx.account_id,
  category_id: tx.category_id,
});

/** A fatura no formato do checklist, para reaproveitar o `useSettleItem` (FE-041). */
export const statementItem = (s: Statement): StatementItem => ({
  item_kind: 'statement',
  item_id: s.id,
  label: s.account_name,
  type: 'expense',
  due_date: s.due_date,
  amount_cents: s.amount_cents,
  pending_cents: s.pending_cents,
  is_settled: s.status === 'paid',
  account_id: s.account_id,
  settled_amount_cents: s.settled_amount_cents,
  status: s.status,
  carried_in_cents: s.carried_in_cents,
  carried_out_cents: s.carried_out_cents,
});

const countText = (count: number) =>
  count === 1 ? t('transactions.list.countOne') : t('transactions.list.count', { count });

export interface AccountGroupProps {
  group: Group;
  /** A fatura do cartão no ciclo (BE-061), quando a conta é cartão. */
  statement: Statement | null;
  /** Mostra o botão Pagar (editor e ciclo não fechado). */
  canPay: boolean;
  paying: boolean;
  onPay: (statement: Statement) => void;
  children: React.ReactNode;
}

/**
 * Um bloco da planilha (INTER, NU…): nome com a cor da conta, quantidade e total do filtro inteiro
 * (`totals.by_account`); nos cartões, a fatura com vencimento, situação e Pagar.
 */
export function AccountGroup({
  group,
  statement,
  canPay,
  paying,
  onPay,
  children,
}: AccountGroupProps) {
  const name =
    group.account?.name ??
    (group.accountId === null
      ? t('transactions.list.noAccount')
      : t('transactions.list.archivedAccount'));
  const id = `account-${group.accountId ?? 'none'}`;
  const isPaid = statement?.settled_at != null;

  return (
    <section
      className={classes.group}
      aria-labelledby={id}
      style={
        { '--account-color': colorOrNeutral(group.account?.color ?? null) } as React.CSSProperties
      }
    >
      <header className={classes.groupHead}>
        <div className={classes.groupTitle}>
          <h2 id={id} className={classes.groupName}>
            {name}
          </h2>
          {group.totals && (
            <span className={classes.groupCount}>{countText(group.totals.count)}</span>
          )}
        </div>
        <MoneyText cents={group.totals?.amount_cents ?? 0} className={classes.groupTotal} />
        {statement && (
          <div className={classes.statement}>
            <Text span size="sm" c="dimmed">
              {statement.due_date
                ? t('transactions.statement.due', { date: formatDate(statement.due_date) })
                : t('transactions.statement.noDue')}
            </Text>
            <Badge
              variant={isPaid ? 'light' : 'outline'}
              color={isPaid ? 'teal' : 'gray'}
              radius="sm"
              size="sm"
            >
              {isPaid ? t('transactions.statement.paid') : t('transactions.statement.open')}
            </Badge>
            {canPay && !isPaid && (
              <Button
                size="compact-sm"
                variant="light"
                loading={paying}
                onClick={() => onPay(statement)}
                aria-label={t('transactions.statement.payLabel', { label: statement.account_name })}
              >
                {t('transactions.statement.pay')}
              </Button>
            )}
          </div>
        )}
      </header>
      {group.items.length > 0 ? (
        <ul className={classes.rows} aria-labelledby={id}>
          {children}
        </ul>
      ) : (
        <Text size="sm" c="dimmed" className={classes.notLoaded}>
          {t('transactions.list.notLoaded')}
        </Text>
      )}
    </section>
  );
}
