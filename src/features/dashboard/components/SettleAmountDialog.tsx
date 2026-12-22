import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { MoneyInput } from '@/components/MoneyInput';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { StatementItem } from '../hooks/useChecklist';

/**
 * "Pagar outro valor" da fatura (FE-041). O campo é o total pago até agora (`settled_amount_cents`),
 * porque a API substitui o que havia, sem somar (FE-085); vem com o que já está registrado e mostra
 * quanto falta com o valor digitado. Aberto pelo botão da linha ou pelo clique direito no item.
 */
export function SettleAmountDialog({
  item,
  onClose,
  onConfirm,
}: {
  item: StatementItem | null;
  onClose: () => void;
  onConfirm: (item: StatementItem, amountCents: number) => void;
}) {
  return (
    <Modal
      opened={item !== null}
      onClose={onClose}
      title={item ? t('dashboard.checklist.settleDialog.title', { label: item.label }) : ''}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      {item && (
        <AmountForm key={item.item_id} item={item} onClose={onClose} onConfirm={onConfirm} />
      )}
    </Modal>
  );
}

/** Como a fatura fica com o total digitado. */
function effectText(amount: number, paid: number): string {
  if (paid === 0) return t('dashboard.checklist.settleDialog.nothing');
  if (paid < amount) {
    return t('dashboard.checklist.settleDialog.missing', { value: formatMoney(amount - paid) });
  }
  return t(
    paid > amount
      ? 'dashboard.checklist.settleDialog.exceeds'
      : 'dashboard.checklist.settleDialog.full',
  );
}

function AmountForm({
  item,
  onClose,
  onConfirm,
}: {
  item: StatementItem;
  onClose: () => void;
  onConfirm: (item: StatementItem, amountCents: number) => void;
}) {
  const partial = item.status === 'partial';
  const paid = item.settled_amount_cents ?? 0;
  const [cents, setCents] = useState<number | null>(partial ? paid : item.amount_cents);
  // Zerar só faz sentido com algo registrado: apaga o pagamento.
  const valid = cents !== null && (cents > 0 || partial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        onConfirm(item, cents);
        onClose();
      }}
    >
      <Stack gap="md">
        <Text size="sm">
          {t(
            partial
              ? 'dashboard.checklist.settleDialog.bodyPartial'
              : 'dashboard.checklist.settleDialog.body',
            {
              value: formatMoney(item.amount_cents),
              paid: formatMoney(paid),
            },
          )}
        </Text>
        <MoneyInput
          label={t('dashboard.checklist.settleDialog.amount')}
          value={cents}
          onChange={setCents}
          data-autofocus
          required
        />
        <Text size="sm" role="status">
          {valid && effectText(item.amount_cents, cents)}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" disabled={!valid}>
            {t('dashboard.checklist.settleDialog.confirm')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
