import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  ColorInput,
  Fieldset,
  Group,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { ACCOUNT_SWATCHES } from '@/features/accounts/schemas';
import { t } from '@/i18n/pt-BR';
import { useCreatePrepaidCard, useUpdatePrepaidCard } from '../api';
import {
  prepaidChanges,
  prepaidFormDefaults,
  prepaidFormSchema,
  toPrepaidFields,
  type PrepaidFormData,
  type PrepaidFormValues,
} from '../schemas';
import type { PrepaidCard } from '../types';

const formErrors: ErrorMessageOverrides = {
  codes: { DUPLICATE_NAME: t('prepaid.form.duplicateName') },
};

/**
 * Formulário do cartão pré-pago (FE-165). O saldo só entra ao criar: depois, muda por gasto, recarga ou
 * conferência, que ficam no histórico do cartão.
 */
export function PrepaidForm({
  card: current,
  onDone,
}: {
  card: PrepaidCard | null;
  onDone: () => void;
}) {
  // Como estava ao abrir (FE-152): se mudar em outro aparelho, só vai no salvar o que se mexeu aqui.
  const [card] = useState(current);
  const create = useCreatePrepaidCard();
  const update = useUpdatePrepaidCard();
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por formulário: reenviar depois de uma falha de rede não duplica o cartão.
  const [draftId] = useState(() => crypto.randomUUID());

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PrepaidFormValues, unknown, PrepaidFormData>({
    resolver: zodResolver(prepaidFormSchema),
    defaultValues: prepaidFormDefaults(card),
  });
  const topupDay = useWatch({ control, name: 'topup_day' });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (card) {
        const body = prepaidChanges(card, values);
        if (Object.keys(body).length > 0) await update.mutateAsync({ id: card.id, body });
      } else {
        await create.mutateAsync({
          id: draftId,
          ...toPrepaidFields(values),
          balance_cents: values.balance_cents ?? 0,
        });
      }
      toast.success(t(card ? 'prepaid.form.saved' : 'prepaid.form.created', { name: values.name }));
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<keyof PrepaidFormValues>(error, setError, formErrors);
      if (applied === 0) setFormError(errorMessage(error, formErrors));
    }
  });

  return (
    <form
      noValidate
      aria-label={
        card ? t('prepaid.form.editTitle', { name: card.name }) : t('prepaid.form.newTitle')
      }
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('prepaid.form.name')}
          placeholder={t('prepaid.form.namePlaceholder')}
          required
          maxLength={80}
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        {!card && (
          <Controller
            control={control}
            name="balance_cents"
            render={({ field }) => (
              <MoneyInput
                label={t('prepaid.form.balance')}
                description={t('prepaid.form.balanceHint')}
                compactPreview
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                error={errors.balance_cents?.message}
              />
            )}
          />
        )}
        <Fieldset legend={t('prepaid.form.topup')}>
          <Stack gap="xs">
            <Text size="xs" c="dimmed">
              {t('prepaid.form.topupHint')}
            </Text>
            <SimpleGrid cols={2} spacing="sm">
              <Controller
                control={control}
                name="topup_cents"
                render={({ field }) => (
                  <MoneyInput
                    label={t('prepaid.form.topupAmount')}
                    compactPreview
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    error={errors.topup_cents?.message}
                  />
                )}
              />
              <Controller
                control={control}
                name="topup_day"
                render={({ field }) => (
                  <NumberInput
                    label={t('prepaid.form.topupDay')}
                    min={1}
                    max={31}
                    allowDecimal={false}
                    allowNegative={false}
                    clampBehavior="none"
                    value={field.value}
                    onChange={(value) => field.onChange(value === '' ? '' : Number(value))}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                    error={errors.topup_day?.message}
                  />
                )}
              />
            </SimpleGrid>
            <div role="status">
              {topupDay !== '' && topupDay >= 29 && topupDay <= 31 && (
                <Text size="xs" c="dimmed">
                  {t('prepaid.form.shortMonths')}
                </Text>
              )}
            </div>
          </Stack>
        </Fieldset>
        <Controller
          control={control}
          name="color"
          render={({ field }) => (
            <ColorInput
              label={t('prepaid.form.color')}
              format="hex"
              swatches={ACCOUNT_SWATCHES}
              swatchesPerRow={6}
              withEyeDropper={false}
              placeholder="#RRGGBB"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              error={errors.color?.message}
            />
          )}
        />
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onDone}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
