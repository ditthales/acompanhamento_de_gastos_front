import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { MoneyInput } from '@/components/MoneyInput';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { SettleableItem } from '../hooks/useChecklist';

/**
 * "Pagar outro valor" da fatura (FE-041): o valor pago de fato (`settled_amount_cents`), quando
 * difere da soma. Aberto pelo botão da linha ou pelo clique direito no item.
 */
export function SettleAmountDialog({
  item,
  onClose,
  onConfirm,
}: {
  item: SettleableItem | null;
  onClose: () => void;
  onConfirm: (item: SettleableItem, amountCents: number) => void;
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

function AmountForm({
  item,
  onClose,
  onConfirm,
}: {
  item: SettleableItem;
  onClose: () => void;
  onConfirm: (item: SettleableItem, amountCents: number) => void;
}) {
  const [cents, setCents] = useState<number | null>(item.amount_cents);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (cents === null) return;
        onConfirm(item, cents);
        onClose();
      }}
    >
      <Stack gap="md">
        <Text size="sm">
          {t('dashboard.checklist.settleDialog.body', { value: formatMoney(item.amount_cents) })}
        </Text>
        <MoneyInput
          label={t('dashboard.checklist.settleDialog.amount')}
          value={cents}
          onChange={setCents}
          data-autofocus
          required
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" disabled={cents === null}>
            {t('dashboard.checklist.settleDialog.confirm')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
