import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import type { Cycle } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { movementErrors, useCreateGoalMovement } from '../hooks/useGoalMovement';
import { goalForecast, movementEffect } from '../lib/forecast';
import { movementFormSchema, type MovementFormValues, type MovementKind } from '../schemas';
import type { Goal } from '../types';

export interface MovementFormProps {
  goal: Goal;
  kind: MovementKind;
  /** Ciclo em que conta, quando veio do checklist; nulo, o servidor usa o que contém a data. */
  cycleId: string | null;
  cycles: Cycle[];
  today: string;
  /** O que falta do planejado, para já vir preenchido. */
  suggestedCents: number | null;
  onClose: () => void;
}

/** Aportar ou retirar (FE-094): valor, data e notas, com o efeito na previsão antes de confirmar. */
export function MovementForm({
  goal,
  kind,
  cycleId,
  cycles,
  today,
  suggestedCents,
  onClose,
}: MovementFormProps) {
  const create = useCreateGoalMovement(goal.id);
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por diálogo: reenviar depois de uma falha de rede não duplica o movimento.
  const [draftId] = useState(() => crypto.randomUUID());
  const withdrawal = kind === 'withdrawal';

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<MovementFormValues>({
    resolver: zodResolver(movementFormSchema(kind, goal.balance_cents)),
    defaultValues: { amount_cents: suggestedCents, occurred_on: today, notes: '' },
  });
  const [amount, date] = useWatch({ control, name: ['amount_cents', 'occurred_on'] });
  const signed = (cents: number) => (withdrawal ? -cents : cents);

  const cycle = cycles.find((c) =>
    cycleId ? c.id === cycleId : c.start_date <= date && date <= c.end_date,
  );
  const valid = amount !== null && amount > 0 && (!withdrawal || amount <= goal.balance_cents);
  const effect = valid ? movementEffect(goal, signed(amount), `${today.slice(0, 7)}-01`) : null;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { movement, goal: updated } = await create.mutateAsync({
        id: draftId,
        amount_cents: signed(values.amount_cents!),
        occurred_on: values.occurred_on,
        ...(cycleId ? { cycle_id: cycleId } : {}),
        notes: values.notes || null,
      });
      const done = t(withdrawal ? 'goals.movement.withdrawn' : 'goals.movement.deposited', {
        amount: formatMoney(Math.abs(movement.amount_cents)),
        name: goal.name,
      });
      toast.success(updated.target_cents === null ? done : `${done} ${goalForecast(updated)}.`);
      onClose();
    } catch (error) {
      if (applyFieldErrors<keyof MovementFormValues>(error, setKnownError, movementErrors) === 0) {
        setFormError(errorMessage(error, movementErrors));
      }
    }
  });

  /** Um `field` que o formulário não tem (`goal_id`) vira aviso no topo. */
  const setKnownError = (
    name: keyof MovementFormValues,
    error: { type: string; message: string },
  ) => {
    if (['amount_cents', 'occurred_on', 'notes'].includes(name)) setError(name, error);
    else setFormError(error.message);
  };

  return (
    <form
      noValidate
      aria-label={t(withdrawal ? 'goals.movement.withdraw' : 'goals.movement.deposit')}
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
                label={t('goals.movement.amount')}
                description={
                  withdrawal
                    ? t('goals.movement.available', { balance: formatMoney(goal.balance_cents) })
                    : undefined
                }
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
            {effect}
          </Text>
        </Stack>
        <TextInput
          type="date"
          label={t('goals.movement.date')}
          description={cycle && t('goals.movement.cycle', { label: cycle.label })}
          required
          error={errors.occurred_on?.message}
          {...register('occurred_on')}
        />
        <Textarea
          label={t('goals.form.notes')}
          autosize
          minRows={2}
          error={errors.notes?.message}
          {...register('notes')}
        />
        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t(withdrawal ? 'goals.movement.withdraw' : 'goals.movement.deposit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
