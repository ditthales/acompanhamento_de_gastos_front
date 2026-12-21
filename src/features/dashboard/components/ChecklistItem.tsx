import { ActionIcon, Anchor, Checkbox, Tooltip } from '@mantine/core';
import { IconCash } from '@tabler/icons-react';
import { Link } from 'react-router';
import type { ChecklistItem as Item } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { SettleableItem } from '../hooks/useChecklist';
import classes from './Checklist.module.css';

export interface ChecklistItemProps {
  item: Item;
  cycleId: string;
  /** Hoje no fuso do usuário (`YYYY-MM-DD`), para saber o que venceu. */
  today: string;
  /** Pode marcar (editor e ciclo não fechado). */
  canSettle: boolean;
  onToggle: (item: SettleableItem, settled: boolean) => void;
  onPayOther: (item: SettleableItem) => void;
  /** O valor a receber de uma pessoa não se marca direto: a caixa abre "Registrar acerto" (FE-071). */
  onSettleReceivable: (item: Extract<Item, { item_kind: 'receivable' }>) => void;
}

/** Uma linha do checklist: caixa, nome, vencimento (com "vencido") e valor. */
export function ChecklistItem({
  item,
  cycleId,
  today,
  canSettle,
  onToggle,
  onPayOther,
  onSettleReceivable,
}: ChecklistItemProps) {
  const overdue = !item.is_settled && item.due_date !== null && item.due_date < today;
  const income = item.type === 'income';

  let meta: string | null = null;
  if (item.item_kind === 'receivable') {
    meta = t('dashboard.checklist.receivableDetail', {
      owed: formatMoney(item.owed_cents),
      settled: formatMoney(item.settled_cents),
    });
  } else if (item.due_date) {
    meta = overdue
      ? `${t('dashboard.checklist.dueOverdue', { date: formatDate(item.due_date) })} · ${t('dashboard.checklist.overdue')}`
      : t('dashboard.checklist.due', { date: formatDate(item.due_date) });
  }
  if (item.item_kind === 'statement' && item.is_settled && item.settled_amount_cents !== null) {
    meta = t('dashboard.checklist.paidOther', { value: formatMoney(item.settled_amount_cents) });
  }

  const name =
    item.item_kind === 'statement' ? (
      <Anchor
        component={Link}
        to={`/ciclos/${encodeURIComponent(cycleId)}/lancamentos?account_id=${encodeURIComponent(item.account_id)}`}
        className={classes.name}
        c="inherit"
      >
        {item.label}
      </Anchor>
    ) : item.item_kind === 'receivable' ? (
      <Anchor
        component={Link}
        to={`/pessoas/${encodeURIComponent(item.item_id)}`}
        className={classes.name}
        c="inherit"
      >
        {item.label}
      </Anchor>
    ) : (
      <span className={classes.name}>{item.label}</span>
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
      {item.item_kind === 'receivable' ? (
        // Já acertado não desmarca aqui: o acerto é excluído no extrato (link no nome).
        <Checkbox
          checked={item.is_settled}
          disabled={!canSettle || item.is_settled}
          aria-haspopup="dialog"
          aria-label={t('dashboard.checklist.markReceived', { label: item.label })}
          onChange={() => onSettleReceivable(item)}
        />
      ) : (
        <Checkbox
          checked={item.is_settled}
          disabled={!canSettle}
          aria-label={t(
            income ? 'dashboard.checklist.markReceived' : 'dashboard.checklist.markPaid',
            { label: item.label },
          )}
          onChange={(event) => onToggle(item, event.currentTarget.checked)}
        />
      )}
      <span className={classes.body}>
        {name}
        {meta && <span className={classes.meta}>{meta}</span>}
      </span>
      <span className={classes.amount}>{formatMoney(item.amount_cents)}</span>
      {item.item_kind === 'statement' && canSettle && !item.is_settled ? (
        <Tooltip label={t('dashboard.checklist.payOther')} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t('dashboard.checklist.payOtherLabel', { label: item.label })}
            onClick={() => onPayOther(item)}
          >
            <IconCash size={16} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      ) : (
        <span className={classes.spacer} aria-hidden="true" />
      )}
    </li>
  );
}
