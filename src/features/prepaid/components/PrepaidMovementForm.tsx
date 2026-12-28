import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { prepaidErrors, usePrepaidMovement } from '../hooks/usePrepaidMovement';
import { dayMonth } from '../lib/status';
import { prepaidMovementFormSchema, type PrepaidMovementFormValues } from '../schemas';
import type { PrepaidCard, PrepaidMovement } from '../types';

export interface PrepaidMovementFormProps {
  card: PrepaidCard;
  kind: 'spend' | 'topup';
  /** O lançamento a corrigir; sem ele, é um novo. */
  movement?: PrepaidMovement;
  today: string;
  onClose: () => void;
}

/**
 * Gasto ou recarga (FE-166), novo ou a corrigir. O valor em foco basta: a data já é hoje e a descrição é
 * opcional. Mostra como o saldo fica antes de salvar.
 */
export function PrepaidMovementForm({
  card,
  kind,
  movement,
  today,
  onClose,
}: PrepaidMovementFormProps) {
  const { save, edit, erase, saving, removing } = usePrepaidMovement(card);
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por diálogo: reenviar depois de uma falha de rede não duplica o lançamento.
  const [draftId] = useState(() => crypto.randomUUID());
  const topup = kind === 'topup';

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PrepaidMovementFormValues>({
    resolver: zodResolver(prepaidMovementFormSchema(today)),
    defaultValues: {
      amount_cents: movement ? Math.abs(movement.amount_cents) : topup ? card.topup_cents : null,
      occurred_on: movement?.occurred_on ?? today,
      description: movement?.description ?? '',
    },
  });
  const [amount, date] = useWatch({ control, name: ['amount_cents', 'occurred_on'] });

  const without = card.balance_cents - (movement?.amount_cents ?? 0);
  const after = amount && amount > 0 ? without + (topup ? amount : -amount) : null;
  // A conferência já contou o que veio antes dela.
  const checked = card.last_checked_on;
  const alreadyCounted =
    checked !== null && date !== '' && date < checked && date !== movement?.occurred_on;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = {
      amount_cents: values.amount_cents!,
      occurred_on: values.occurred_on,
      description: values.description || null,
    };
    try {
      if (movement) await edit(movement, body);
      else await save({ id: draftId, kind, ...body });
      onClose();
    } catch (error) {
      if (applyFieldErrors<keyof PrepaidMovementFormValues>(error, setError, prepaidErrors) === 0) {
        setFormError(errorMessage(error, prepaidErrors));
      }
    }
  });

  const onDelete = async () => {
    try {
      await erase(movement!);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, prepaidErrors));
    }
  };

  return (
    <form
      noValidate
      aria-label={t(topup ? 'prepaid.movement.topup' : 'prepaid.movement.spend')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="sm">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <Stack gap={4}>
          <Controller
            control={control}
            name="amount_cents"
            render={({ field }) => (
              <MoneyInput
                label={t('prepaid.movement.amount')}
                required
                compactPreview
                data-autofocus
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                error={errors.amount_cents?.message}
              />
            )}
          />
          <Text size="sm" role="status">
            {after !== null && t('prepaid.movement.after', { balance: formatMoney(after) })}
          </Text>
        </Stack>
        <Stack gap={4}>
          <TextInput
            type="date"
            label={t('prepaid.movement.date')}
            max={today}
            required
            error={errors.occurred_on?.message}
            {...register('occurred_on')}
          />
          <Text size="sm" c="dimmed" role="status">
            {alreadyCounted &&
              t(topup ? 'prepaid.movement.topupCounted' : 'prepaid.movement.spendCounted', {
                date: dayMonth(checked),
              })}
          </Text>
        </Stack>
        <TextInput
          label={t('prepaid.movement.description')}
          maxLength={200}
          error={errors.description?.message}
          {...register('description')}
        />
        <Group justify="space-between" mt="xs" gap="xs">
          {movement && (
            <Button
              variant="subtle"
              color="red"
              px="xs"
              loading={removing}
              aria-label={t('prepaid.movement.deleteNamed', {
                kind: t(topup ? 'prepaid.movement.topup' : 'prepaid.movement.spend').toLowerCase(),
                date: formatDate(movement.occurred_on),
              })}
              onClick={() => void onDelete()}
            >
              {t('prepaid.movement.delete')}
            </Button>
          )}
          <Group gap="xs" ml="auto">
            <Button variant="default" onClick={onClose}>
              {t('actions.cancel')}
            </Button>
            <Button type="submit" loading={saving}>
              {t('registry.save')}
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}
