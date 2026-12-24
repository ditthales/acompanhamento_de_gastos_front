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
import { planErrors } from '@/features/installments/components/InstallmentPlanForm';
import { useCreatePlan } from '@/features/installments/hooks/useCreatePlan';
import { useCurrentMonth } from '@/features/installments/hooks/useCurrentMonth';
import { useInstallmentPlans } from '@/features/installments/hooks/useInstallmentPlans';
import { toPlanBody } from '@/features/installments/schemas';
import { t } from '@/i18n/pt-BR';
import { useCreateAccount, useUpdateAccount } from '../hooks/useAccounts';
import { loanWithoutPlans } from '../loan';
import {
  ACCOUNT_KINDS,
  ACCOUNT_SWATCHES,
  accountChanges,
  accountFormDefaults,
  accountFormSchema,
  hasCardFields,
  hasDueDay,
  loanPlanValues,
  toAccountFields,
  type AccountFormData,
  type AccountFormValues,
} from '../schemas';
import type { Account } from '../types';
import { LoanFields } from './LoanFields';

export interface AccountFormProps {
  /** Conta a editar; sem ela, cria uma nova. */
  account?: Account | null;
  /** Posição da conta nova (fim da lista). */
  sortOrder: number;
  /** Valores iniciais de uma conta nova (sugestões do primeiro acesso, FE-014). */
  initial?: Partial<AccountFormValues>;
  /** Só o essencial, sem Instituição e Limite (FE-014); o que eles tinham é mantido ao salvar. */
  compact?: boolean;
  /** Abre com "Informar as parcelas agora" marcado (FE-124); conta nova já abre assim. */
  fillLoan?: boolean;
  onDone: () => void;
}

/**
 * Formulário de conta (FE-020). Fechamento e limite só aparecem para cartão; vencimento para
 * cartão (obrigatório) e empréstimo. Criar manda `POST`; editar manda `PATCH` só com o que mudou.
 * O empréstimo que ainda não tem parcelas pede por elas, e salvar cria também o parcelamento, de
 * onde vem a despesa de cada ciclo (FE-124).
 */
export function AccountForm({
  account,
  sortOrder,
  initial,
  compact = false,
  fillLoan = !account,
  onDone,
}: AccountFormProps) {
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const createPlan = useCreatePlan();
  const [formError, setFormError] = useState<string | null>(null);
  // Se o parcelamento falha depois da conta salva, tentar de novo parte da conta que já existe, com
  // o mesmo id de parcelamento.
  const [saved, setSaved] = useState(account ?? null);
  const [planId] = useState(() => crypto.randomUUID());

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AccountFormValues, unknown, AccountFormData>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: { ...accountFormDefaults(account, fillLoan), ...initial },
  });
  const kind = useWatch({ control, name: 'kind' });
  const loan = kind === 'loan';
  const { currentMonth, cycle, ready } = useCurrentMonth(loan);
  const plans = useInstallmentPlans({ state: 'all' }).data?.items;
  const asksPlan = loan && ready && (!account || loanWithoutPlans({ ...account, kind }, plans));

  /** No primeiro acesso a lista logo acima já mostra o que foi salvo: sem aviso. */
  const notify = (message: string) => {
    if (!compact) toast.success(message);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    let target = saved;
    try {
      if (target) {
        const body = accountChanges(target, values);
        if (Object.keys(body).length > 0) {
          target = await update.mutateAsync({ id: target.id, body });
        }
      } else {
        target = await create.mutateAsync({
          ...toAccountFields(values),
          sort_order: sortOrder,
        });
      }
      setSaved(target);
    } catch (error) {
      if (isApiError(error) && error.details[0]?.issue === 'account_has_transactions') {
        setError('kind', { type: 'server', message: t('accounts.kindChangeBlocked') });
        return;
      }
      if (isApiError(error) && error.details[0]?.issue === 'account_has_recurring_income') {
        setError('kind', { type: 'server', message: t('accounts.kindIncomeBlocked') });
        return;
      }
      if (applyFieldErrors<keyof AccountFormValues>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
      return;
    }

    if (asksPlan && values.loan.fill) {
      const plan = loanPlanValues(values.name, target.id, values.loan, currentMonth);
      try {
        await createPlan.mutateAsync({
          id: planId,
          ...toPlanBody(plan, { currentMonth, splitRuleId: null }),
        });
      } catch (error) {
        // `DUPLICATE_ID`: a tentativa anterior gravou e só a resposta se perdeu.
        if (!isApiError(error) || error.code !== 'DUPLICATE_ID') {
          setFormError(t('accounts.loan.planFailed', { reason: errorMessage(error, planErrors) }));
          return;
        }
      }
    }
    notify(t(account ? 'accounts.saved' : 'accounts.created', { name: values.name }));
    onDone();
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

        {asksPlan && (
          <LoanFields
            control={control}
            errors={errors.loan}
            currentMonth={currentMonth}
            cycle={cycle}
          />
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
          <Button
            type="submit"
            loading={create.isPending || update.isPending || createPlan.isPending}
            disabled={loan && !account && !ready}
          >
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
