import { Badge, Button, Text } from '@mantine/core';
import type { ChecklistItem, Statement } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import type { StatementItem } from '@/features/dashboard/hooks/useChecklist';
import { differenceText, statementDifference } from '@/features/dashboard/lib/close-statement';
import { colorOrNeutral } from '@/lib/color';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { AccountGroup as Group } from '../lib/group-transactions';
import type { Transaction } from '../types';
import { FlowTotal, flowOf, type TotalShare } from './FlowTotal';
import classes from './Transactions.module.css';

export type TransactionItem = Extract<ChecklistItem, { item_kind: 'transaction' }>;

/** Um lançamento fora de cartão no formato do checklist, para o selo do FE-054. */
export const transactionItem = (tx: Transaction): TransactionItem => ({
  item_kind: 'transaction',
  item_id: tx.id,
  label: tx.description,
  type: tx.type,
  due_date: tx.due_date,
  custom_dates: tx.custom_dates,
  recurring_template_id: tx.recurring_template_id,
  custom_amount: tx.custom_amount,
  installment_plan_id: tx.installment_plan_id,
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
  custom_dates: s.custom_dates,
  amount_cents: s.amount_cents,
  pending_cents: s.pending_cents,
  is_settled: s.status === 'paid',
  account_id: s.account_id,
  settled_amount_cents: s.settled_amount_cents,
  status: s.status,
  carried_in_cents: s.carried_in_cents,
  carried_out_cents: s.carried_out_cents,
  closed_on: s.closed_on,
  projected_cents: s.projected_cents,
});

const STATUS_COLORS = { open: 'gray', partial: 'yellow', paid: 'teal' } as const;

const countText = (count: number) =>
  count === 1 ? t('transactions.list.countOne') : t('transactions.list.count', { count });

export interface AccountGroupProps {
  group: Group;
  /** A fatura do cartão no ciclo (BE-061), quando a conta é cartão. */
  statement: Statement | null;
  /** Valor cheio ou só a minha parte. */
  share: TotalShare;
  /** O grupo tem todas as compras do cartão: o resto da fatura anterior entra no total. */
  complete: boolean;
  /** Mostra o botão Pagar (editor e ciclo não fechado). */
  canPay: boolean;
  paying: boolean;
  onPay: (statement: Statement) => void;
  /** Fechar a fatura com a data e o valor reais, ou corrigir (FE-162). */
  onCloseStatement: (statement: Statement) => void;
  children: React.ReactNode;
}

/**
 * Um bloco da planilha (INTER, NU…): nome com a cor da conta, quantidade e total do filtro inteiro
 * (`totals.by_account`); nos cartões, a fatura com vencimento, situação e Pagar. O resto que veio da
 * fatura anterior não é lançamento: soma no total e tem uma linha própria (FE-085). O mesmo vale para a
 * diferença de uma fatura fechada com o valor real (FE-162).
 */
export function AccountGroup({
  group,
  statement,
  share,
  complete,
  canPay,
  paying,
  onPay,
  onCloseStatement,
  children,
}: AccountGroupProps) {
  const name =
    group.account?.name ??
    (group.accountId === null
      ? t('transactions.list.noAccount')
      : t('transactions.list.archivedAccount'));
  const id = `account-${group.accountId ?? 'none'}`;
  const flow = flowOf(group.totals, share);
  const carriedIn = complete ? (statement?.carried_in_cents ?? 0) : 0;
  const difference = statement ? statementDifference(statement) : 0;
  const closed = statement !== null && statement.closed_on !== null;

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
        <span className={classes.groupTotal}>
          <FlowTotal
            income={flow.income}
            expense={flow.expense + carriedIn + (complete ? difference : 0)}
          />
        </span>
        {statement && (
          <div className={classes.statement}>
            <Text span size="sm" c="dimmed">
              {statement.due_date
                ? t('transactions.statement.due', { date: formatDate(statement.due_date) })
                : t('transactions.statement.noDue')}
            </Text>
            <Badge
              variant={statement.status === 'open' ? 'outline' : 'light'}
              color={STATUS_COLORS[statement.status]}
              radius="sm"
              size="sm"
            >
              {/* "Em aberto" ao lado de "Fechada" confundiria: aqui é o pagamento que falta. */}
              {t(
                `transactions.statement.${closed && statement.status === 'open' ? 'toPay' : statement.status}`,
              )}
            </Badge>
            {closed && (
              <Badge variant="light" color="gray" radius="sm" size="sm">
                {t('statements.closed')}
              </Badge>
            )}
            {statement.status === 'partial' && (
              <Text span size="sm">
                {t('transactions.statement.progress', {
                  paid: formatMoney(statement.settled_amount_cents ?? 0),
                  missing: formatMoney(statement.pending_cents),
                })}
              </Text>
            )}
            {canPay && statement.status !== 'paid' && (
              <Button
                size="compact-sm"
                variant="light"
                loading={paying}
                onClick={() => onPay(statement)}
                aria-label={t(
                  statement.status === 'partial'
                    ? 'transactions.statement.completeLabel'
                    : 'transactions.statement.payLabel',
                  { label: statement.account_name },
                )}
              >
                {t(
                  statement.status === 'partial'
                    ? 'transactions.statement.complete'
                    : 'transactions.statement.pay',
                )}
              </Button>
            )}
            {canPay && (
              <Button
                size="compact-sm"
                variant="subtle"
                onClick={() => onCloseStatement(statement)}
                aria-label={t(
                  closed ? 'statements.actions.editLabel' : 'statements.actions.closeLabel',
                  { label: statement.account_name },
                )}
              >
                {t(closed ? 'statements.actions.edit' : 'statements.actions.close')}
              </Button>
            )}
            {statement.closed_on !== null && (
              <Text size="sm" c="dimmed" className={classes.statementNote}>
                {[
                  t('statements.closedOn', { date: formatDate(statement.closed_on) }),
                  differenceText(difference),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
            )}
            {(carriedIn > 0 || statement.carried_out_cents > 0) && (
              <Text size="sm" c="dimmed" className={classes.statementNote}>
                {carriedIn > 0 && t('statements.carriedIn', { value: formatMoney(carriedIn) })}
                {carriedIn > 0 && statement.carried_out_cents > 0 && '. '}
                {statement.carried_out_cents > 0 &&
                  t('statements.carriedOut', { value: formatMoney(statement.carried_out_cents) })}
              </Text>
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
          {t(group.totals ? 'transactions.list.notLoaded' : 'transactions.list.noPurchases')}
        </Text>
      )}
    </section>
  );
}
