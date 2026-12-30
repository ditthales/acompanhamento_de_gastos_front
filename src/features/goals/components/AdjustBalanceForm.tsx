import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useAdjustGoalBalance } from '../api';
import { movementErrors } from '../hooks/useGoalMovement';
import type { Goal } from '../types';

function difference(cents: number): string {
  if (cents === 0) return t('goals.adjust.same');
  return t(cents < 0 ? 'goals.adjust.less' : 'goals.adjust.more', {
    amount: formatMoney(Math.abs(cents)),
  });
}

/**
 * "Ajustar saldo" (FE-176): quanto há na reserva agora, por exemplo depois de um rendimento. A diferença
 * entra no histórico como ajuste, sem contar como aporte e sem mexer no ciclo.
 */
export function AdjustBalanceForm({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const adjust = useAdjustGoalBalance(goal.id);
  const [cents, setCents] = useState<number | null>(null);
  const [fieldError, setFieldError] = useState<string>();
  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (cents === null || cents < 0) {
      setFieldError(t(cents === null ? 'goals.adjust.missing' : 'goals.adjust.negative'));
      return;
    }
    try {
      const { name, balance_cents } = await adjust.mutateAsync(cents);
      toast.success(t('goals.adjust.done', { name, balance: formatMoney(balance_cents) }));
      onClose();
    } catch (error) {
      setFormError(errorMessage(error, movementErrors));
    }
  };

  return (
    <form
      noValidate
      aria-label={t('goals.adjust.action')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="sm">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <Text size="sm">{t('goals.adjust.note')}</Text>
        <Stack gap={4}>
          <MoneyInput
            label={t('goals.adjust.balance')}
            description={t('goals.adjust.current', { balance: formatMoney(goal.balance_cents) })}
            required
            compactPreview
            data-autofocus
            value={cents}
            onChange={(value) => {
              setCents(value);
              setFieldError(undefined);
            }}
            error={fieldError}
          />
          <Text size="sm" role="status">
            {cents !== null && cents >= 0 && difference(cents - goal.balance_cents)}
          </Text>
        </Stack>
        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={adjust.isPending}>
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
