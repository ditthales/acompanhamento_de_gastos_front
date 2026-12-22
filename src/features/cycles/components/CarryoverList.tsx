import { List, Stack, Text } from '@mantine/core';
import { useId, type ReactNode } from 'react';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { ClosedCycle, CycleCarryover, PendingItem } from '../types';

function carryoverLine(item: CycleCarryover) {
  const vars = { label: item.label, amount: formatMoney(Math.abs(item.amount_cents)) };
  if (item.kind === 'statement') return t('cycles.carryover.statement', vars);
  return item.amount_cents < 0
    ? t('cycles.carryover.iOwe', vars)
    : t('cycles.carryover.person', vars);
}

function pendingLine(item: PendingItem) {
  const vars = { label: item.label, amount: formatMoney(item.pending_cents) };
  if (item.item_kind === 'goal_contribution') {
    return t('cycles.status.close.pendingContribution', vars);
  }
  return item.type === 'income'
    ? t('cycles.status.close.pendingIncome', vars)
    : t('cycles.status.close.pendingExpense', vars);
}

function Block({
  title,
  notes = [],
  children,
}: {
  title: string;
  notes?: string[];
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Stack gap={4}>
      <Text id={id} size="sm" fw={600}>
        {title}
      </Text>
      <List size="sm" spacing={4} aria-labelledby={id}>
        {children}
      </List>
      {notes.map((note) => (
        <Text key={note} size="sm" c="dimmed">
          {note}
        </Text>
      ))}
    </Stack>
  );
}

/**
 * O que passa para o ciclo seguinte (FE-082): o saldo das pessoas e o resto das faturas pagas em
 * parte, como o servidor manda em `carryovers`. Sem destino (`to_cycle: null`), explica que os
 * valores entram quando o próximo ciclo for criado. Vazio, não mostra nada.
 */
export function CarryoverList({ items }: { items: CycleCarryover[] }) {
  if (items.length === 0) return null;
  // Tudo passa para o mesmo ciclo: o primeiro não fechado depois deste (BE-113).
  const to = items[0]!.to_cycle;
  return (
    <Block
      title={
        to ? t('cycles.carryover.title', { label: to.label }) : t('cycles.carryover.titleNoTarget')
      }
      notes={[
        ...(items.some((i) => i.kind === 'statement') ? [t('cycles.carryover.statementNote')] : []),
        ...(to ? [] : [t('cycles.carryover.noTarget')]),
      ]}
    >
      {items.map((item) => (
        <List.Item key={item.kind === 'person' ? item.person_id : item.account_id}>
          {carryoverLine(item)}
        </List.Item>
      ))}
    </Block>
  );
}

/** Os dois blocos de quem fecha um ciclo: o que passa e o que fica pendente nele. */
export function ClosePreview({
  label,
  preview,
}: {
  label: string;
  preview: Pick<ClosedCycle, 'carryovers' | 'pending_items'>;
}) {
  return (
    <>
      <CarryoverList items={preview.carryovers} />
      {preview.pending_items.length > 0 && (
        <Block
          title={t('cycles.status.close.pendingTitle', { label })}
          notes={[
            ...(preview.pending_items.some((i) => i.item_kind === 'statement')
              ? [t('cycles.status.close.pendingStatementNote')]
              : []),
            ...(preview.pending_items.some((i) => i.item_kind === 'goal_contribution')
              ? [t('cycles.status.close.pendingContributionNote')]
              : []),
          ]}
        >
          {preview.pending_items.map((item) => (
            <List.Item key={`${item.item_kind}-${item.item_id}`}>{pendingLine(item)}</List.Item>
          ))}
        </Block>
      )}
    </>
  );
}
