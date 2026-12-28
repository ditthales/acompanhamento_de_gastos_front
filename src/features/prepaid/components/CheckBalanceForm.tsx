import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { prepaidErrors, usePrepaidMovement } from '../hooks/usePrepaidMovement';
import type { PrepaidCard } from '../types';

function difference(cents: number): string {
  if (cents === 0) return t('prepaid.check.same');
  return t(cents < 0 ? 'prepaid.check.less' : 'prepaid.check.more', {
    amount: formatMoney(Math.abs(cents)),
  });
}

/**
 * "Conferir saldo" (FE-166): o que o app do cartão mostra agora. A diferença entra como ajuste; sem
 * diferença, fica só a data da conferência.
 */
export function CheckBalanceForm({ card, onClose }: { card: PrepaidCard; onClose: () => void }) {
  const { checkBalance, saving } = usePrepaidMovement(card);
  const [cents, setCents] = useState<number | null>(null);
  const [missing, setMissing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (cents === null) {
      setMissing(true);
      return;
    }
    try {
      await checkBalance(cents);
      onClose();
    } catch (error) {
      setFormError(errorMessage(error, prepaidErrors));
    }
  };

  return (
    <form
      noValidate
      aria-label={t('prepaid.check.action')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="sm">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <Stack gap={4}>
          <MoneyInput
            label={t('prepaid.check.balance')}
            description={t('prepaid.check.current', { balance: formatMoney(card.balance_cents) })}
            required
            compactPreview
            data-autofocus
            value={cents}
            onChange={(value) => {
              setCents(value);
              setMissing(false);
            }}
            error={missing ? t('prepaid.check.missing') : undefined}
          />
          <Text size="sm" role="status">
            {cents !== null && difference(cents - card.balance_cents)}
          </Text>
        </Stack>
        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
