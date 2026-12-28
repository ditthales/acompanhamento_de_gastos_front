import { ActionIcon, Anchor, Checkbox, Menu } from '@mantine/core';
import {
  IconCalendarEvent,
  IconCash,
  IconDots,
  IconLock,
  IconLockOpen,
  IconPencil,
  IconTrash,
} from '@tabler/icons-react';
import { Link } from 'react-router';
import type { ChecklistItem as Item } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import {
  isInstallmentItem,
  isPersonItem,
  isRecurringItem,
  isSettleable,
  type InstallmentItem,
  type PersonItem,
  type RecurringItem,
  type SettleableItem,
  type StatementItem,
} from '../hooks/useChecklist';
import { differenceText, statementDifference } from '../lib/close-statement';
import classes from './Checklist.module.css';

export interface ChecklistItemProps {
  item: Item;
  cycleId: string;
  /** Hoje no fuso do usuário (`YYYY-MM-DD`), para saber o que venceu. */
  today: string;
  /** Pode marcar (editor e ciclo não fechado). */
  canSettle: boolean;
  onToggle: (item: SettleableItem, settled: boolean) => void;
  onPayOther: (item: StatementItem) => void;
  /** Fechar a fatura com a data e o valor reais, ou corrigir (FE-162). */
  onCloseStatement: (item: StatementItem) => void;
  onReopenStatement: (item: StatementItem) => void;
  /** Mudar a data só neste ciclo (FE-119). */
  onAdjustDates: (item: SettleableItem) => void;
  /** Mudar o valor de um recorrente só neste ciclo (FE-132). */
  onAdjustAmount: (item: RecurringItem) => void;
  /** Excluir o parcelamento inteiro (FE-138). */
  onDeletePlan: (item: InstallmentItem) => void;
  /** O saldo com uma pessoa não se marca direto: a caixa abre "Registrar acerto" (FE-071, FE-080). */
  onSettlePerson: (item: PersonItem) => void;
}

/**
 * Uma linha do checklist: caixa, nome, vencimento (com "vencido") e valor. Pago em parte, o valor em
 * destaque é o que falta. O menu ajusta a data só
 * neste ciclo, muda o valor de um recorrente (FE-132), exclui um parcelamento (FE-138) e, na fatura, paga outro valor (FE-119) e informa o fechamento
 * real (FE-162), também depois de paga. Na parcela já paga, só exclui. Um `item_kind` que o app ainda não conhece vira uma linha só de leitura.
 */
export function ChecklistItem({
  item,
  cycleId,
  today,
  canSettle,
  onToggle,
  onPayOther,
  onCloseStatement,
  onReopenStatement,
  onAdjustDates,
  onAdjustAmount,
  onDeletePlan,
  onSettlePerson,
}: ChecklistItemProps) {
  const overdue = !item.is_settled && item.due_date !== null && item.due_date < today;
  const income = item.type === 'income';
  const partial = !item.is_settled && item.pending_cents !== item.amount_cents;
  const label =
    item.item_kind === 'payable'
      ? t('dashboard.checklist.payTo', { name: item.label })
      : item.label;

  const partlyPaid = item.item_kind === 'statement' && item.status === 'partial';

  let meta: string | null = null;
  if (item.due_date) {
    meta = overdue
      ? `${t('dashboard.checklist.dueOverdue', { date: formatDate(item.due_date) })} · ${t('dashboard.checklist.overdue')}`
      : t('dashboard.checklist.due', { date: formatDate(item.due_date) });
    if (isSettleable(item) && item.custom_dates) meta += ` · ${t('dashboard.checklist.adjusted')}`;
  }
  if (isRecurringItem(item) && item.custom_amount) {
    const adjusted = t('dashboard.checklist.amountAdjusted');
    meta = meta ? `${meta} · ${adjusted}` : adjusted;
  }
  if (item.item_kind === 'statement' && item.is_settled && item.settled_amount_cents !== null) {
    meta = t('dashboard.checklist.paidOther', { value: formatMoney(item.settled_amount_cents) });
  }

  const details = item.item_kind === 'statement' ? statementDetails(item) : [];

  const href = itemHref(item, cycleId);
  const name = href ? (
    <Anchor
      component={Link}
      to={href}
      className={classes.name}
      c={item.is_settled ? 'dimmed' : 'inherit'}
    >
      {label}
    </Anchor>
  ) : (
    <span className={classes.name}>{label}</span>
  );

  return (
    <li
      className={classes.item}
      data-settled={item.is_settled || undefined}
      data-overdue={overdue || undefined}
      onContextMenu={
        item.item_kind === 'statement' && canSettle && !item.is_settled
          ? (event) => {
              event.preventDefault();
              onPayOther(item);
            }
          : undefined
      }
    >
      {isPersonItem(item) ? (
        // Já acertado não desmarca aqui: o acerto é excluído no extrato (link no nome).
        <Checkbox
          checked={item.is_settled}
          disabled={!canSettle || item.is_settled}
          aria-haspopup="dialog"
          aria-label={
            item.item_kind === 'payable'
              ? t('dashboard.checklist.markPaidTo', { name: item.label })
              : t('dashboard.checklist.markReceived', { label: item.label })
          }
          onChange={() => onSettlePerson(item)}
        />
      ) : isSettleable(item) ? (
        <Checkbox
          checked={item.is_settled}
          // Pago em parte: estado intermediário, e o clique completa o pagamento (FE-085).
          indeterminate={partlyPaid}
          aria-checked={partlyPaid ? 'mixed' : undefined}
          disabled={!canSettle}
          aria-label={t(
            income ? 'dashboard.checklist.markReceived' : 'dashboard.checklist.markPaid',
            { label: item.label },
          )}
          onChange={(event) => onToggle(item, event.currentTarget.checked)}
        />
      ) : (
        <UnknownItemCheckbox item={item} />
      )}
      <span className={classes.body}>
        {name}
        {meta && (
          <span className={classes.meta} data-due>
            {meta}
          </span>
        )}
        {details.map((detail) => (
          <span key={detail} className={classes.meta}>
            {detail}
          </span>
        ))}
      </span>
      {partial ? (
        <span className={classes.amount}>
          {t('dashboard.checklist.missing', { value: formatMoney(item.pending_cents) })}{' '}
          <span className={classes.total}>
            {t('dashboard.checklist.missingOf', { total: formatMoney(item.amount_cents) })}
          </span>
        </span>
      ) : (
        <span className={classes.amount}>{formatMoney(item.amount_cents)}</span>
      )}
      {isSettleable(item) &&
      canSettle &&
      (!item.is_settled || isInstallmentItem(item) || item.item_kind === 'statement') ? (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={t('dashboard.checklist.options', { label: item.label })}
            >
              <IconDots size={16} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {!item.is_settled && (
              <Menu.Item
                leftSection={<IconCalendarEvent size={16} aria-hidden="true" />}
                onClick={() => onAdjustDates(item)}
              >
                {t(
                  item.item_kind === 'statement'
                    ? 'dashboard.checklist.adjustDates'
                    : 'dashboard.checklist.adjustDate',
                )}
              </Menu.Item>
            )}
            {isRecurringItem(item) && (
              <Menu.Item
                leftSection={<IconPencil size={16} aria-hidden="true" />}
                onClick={() => onAdjustAmount(item)}
              >
                {t('dashboard.checklist.adjustAmount')}
              </Menu.Item>
            )}
            {item.item_kind === 'statement' && !item.is_settled && (
              <Menu.Item
                leftSection={<IconCash size={16} aria-hidden="true" />}
                onClick={() => onPayOther(item)}
              >
                {t('dashboard.checklist.payOther')}
              </Menu.Item>
            )}
            {item.item_kind === 'statement' && (
              <Menu.Item
                leftSection={
                  item.closed_on === null ? (
                    <IconLock size={16} aria-hidden="true" />
                  ) : (
                    <IconPencil size={16} aria-hidden="true" />
                  )
                }
                onClick={() => onCloseStatement(item)}
              >
                {t(
                  item.closed_on === null ? 'statements.actions.close' : 'statements.actions.edit',
                )}
              </Menu.Item>
            )}
            {item.item_kind === 'statement' && item.closed_on !== null && (
              <Menu.Item
                leftSection={<IconLockOpen size={16} aria-hidden="true" />}
                onClick={() => onReopenStatement(item)}
              >
                {t('statements.actions.reopen')}
              </Menu.Item>
            )}
            {isInstallmentItem(item) && (
              <Menu.Item
                color="red"
                leftSection={<IconTrash size={16} aria-hidden="true" />}
                onClick={() => onDeletePlan(item)}
              >
                {t('dashboard.checklist.deletePlan')}
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      ) : (
        <span className={classes.spacer} aria-hidden="true" />
      )}
    </li>
  );
}

/** A tela do item, aberta pelo nome (FE-169). O lançamento avulso não tem uma. */
function itemHref(item: Item, cycleId: string): string | null {
  if (item.item_kind === 'statement') {
    return `/ciclos/${encodeURIComponent(cycleId)}/lancamentos?account_id=${encodeURIComponent(item.account_id)}`;
  }
  if (isPersonItem(item)) {
    return `/pessoas/${encodeURIComponent(item.item_id)}?ciclo=${encodeURIComponent(cycleId)}`;
  }
  if (isInstallmentItem(item)) return `/prestacoes/${encodeURIComponent(item.installment_plan_id)}`;
  if (item.item_kind === 'transaction' && item.recurring_template_id !== null) {
    return `/cadastros/recorrentes?editar=${encodeURIComponent(item.recurring_template_id)}`;
  }
  return null;
}

/** Quando a fatura fechou (FE-162), o que já foi pago dela e o que passou de uma para outra (FE-085). */
function statementDetails(item: StatementItem): string[] {
  const details = [];
  if (item.closed_on !== null) {
    const closed = t('statements.closedOn', { date: formatDate(item.closed_on) });
    const difference = differenceText(statementDifference(item));
    details.push(difference ? `${closed}, ${difference}` : closed);
  }
  if (item.status === 'partial') {
    details.push(t('statements.paidSoFar', { value: formatMoney(item.settled_amount_cents ?? 0) }));
  }
  if (item.carried_in_cents > 0) {
    details.push(t('statements.carriedIn', { value: formatMoney(item.carried_in_cents) }));
  }
  if (item.carried_out_cents > 0) {
    details.push(t('statements.carriedOut', { value: formatMoney(item.carried_out_cents) }));
  }
  return details;
}

/** Item que o app não sabe marcar (contrato mais novo que esta versão): mostra a situação e só. */
function UnknownItemCheckbox({ item }: { item: Pick<Item, 'label' | 'is_settled' | 'type'> }) {
  return (
    <Checkbox
      checked={item.is_settled}
      disabled
      readOnly
      aria-label={t(
        item.type === 'income'
          ? 'dashboard.checklist.markReceived'
          : 'dashboard.checklist.markPaid',
        { label: item.label },
      )}
    />
  );
}
