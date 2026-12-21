import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  ColorInput,
  Group,
  NativeSelect,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useCreateAccount, useUpdateAccount } from '../hooks/useAccounts';
import {
  ACCOUNT_KINDS,
  ACCOUNT_SWATCHES,
  accountChanges,
  accountFormDefaults,
  accountFormSchema,
  hasCardFields,
  hasDueDay,
  toAccountFields,
  type AccountFormData,
  type AccountFormValues,
} from '../schemas';
import type { Account } from '../types';

export interface AccountFormProps {
  /** Conta a editar; sem ela, cria uma nova. */
  account?: Account | null;
  /** Posição da conta nova (fim da lista). */
  sortOrder: number;
  /** Valores iniciais de uma conta nova (sugestões do primeiro acesso, FE-014). */
  initial?: Partial<AccountFormValues>;
  /** Só o essencial, sem Instituição e Limite (FE-014); o que eles tinham é mantido ao salvar. */
  compact?: boolean;
  onDone: () => void;
}

/**
 * Formulário de conta (FE-020). Fechamento e limite só aparecem para cartão; vencimento para
 * cartão (obrigatório) e empréstimo. Criar manda `POST`; editar manda `PATCH` só com o que mudou.
 */
export function AccountForm({
  account,
  sortOrder,
  initial,
  compact = false,
  onDone,
}: AccountFormProps) {
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AccountFormValues, unknown, AccountFormData>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: { ...accountFormDefaults(account), ...initial },
  });
  const kind = useWatch({ control, name: 'kind' });

  /** No primeiro acesso a lista logo acima já mostra o que foi salvo: sem aviso. */
  const notify = (message: string) => {
    if (!compact) toast.success(message);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (account) {
        const body = accountChanges(account, values);
        if (Object.keys(body).length > 0) await update.mutateAsync({ id: account.id, body });
        notify(t('accounts.saved', { name: values.name }));
      } else {
        await create.mutateAsync({ ...toAccountFields(values), sort_order: sortOrder });
        notify(t('accounts.created', { name: values.name }));
      }
      onDone();
    } catch (error) {
      if (isApiError(error) && error.details[0]?.issue === 'account_has_transactions') {
        setError('kind', { type: 'server', message: t('accounts.kindChangeBlocked') });
        return;
      }
      if (applyFieldErrors<keyof AccountFormValues>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <form
      noValidate
      aria-label={
        account ? t('accounts.editTitle', { name: account.name }) : t('accounts.newTitle')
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
          label={t('accounts.fields.name')}
          required
          maxLength={60}
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        <NativeSelect
          label={t('accounts.fields.kind')}
          data={ACCOUNT_KINDS.map((k) => ({ value: k, label: t(`accounts.kinds.${k}`) }))}
          error={errors.kind?.message}
          {...register('kind')}
        />
        {!compact && (
          <TextInput
            label={t('accounts.fields.institution')}
            description={t('accounts.fields.institutionHint')}
            maxLength={80}
            error={errors.institution?.message}
            {...register('institution')}
          />
        )}

        {hasDueDay(kind) && (
          <SimpleGrid cols={hasCardFields(kind) ? 2 : 1} spacing="md">
            {hasCardFields(kind) && (
              <Controller
                control={control}
                name="closing_day"
                render={({ field }) => (
                  <NumberInput
                    label={t('accounts.fields.closingDay')}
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
                    error={errors.closing_day?.message}
                  />
                )}
              />
            )}
            <Controller
              control={control}
              name="due_day"
              render={({ field }) => (
                <NumberInput
                  label={t('accounts.fields.dueDay')}
                  required={kind === 'credit_card'}
                  description={kind === 'loan' ? t('accounts.fields.dueDayLoanHint') : undefined}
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
                  error={errors.due_day?.message}
                />
              )}
            />
          </SimpleGrid>
        )}
        {hasCardFields(kind) && (
          <>
            <Text size="xs" c="dimmed" mt={-8}>
              {t('accounts.fields.closingDayHint')}
            </Text>
            {!compact && (
              <Controller
                control={control}
                name="credit_limit_cents"
                render={({ field }) => (
                  <MoneyInput
                    label={t('accounts.fields.limit')}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    error={errors.credit_limit_cents?.message}
                  />
                )}
              />
            )}
          </>
        )}

        <Controller
          control={control}
          name="color"
          render={({ field }) => (
            <ColorInput
              label={t('accounts.fields.color')}
              description={t('accounts.fields.colorHint')}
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
