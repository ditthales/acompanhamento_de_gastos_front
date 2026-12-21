import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Group,
  Input,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { CategoryPicker } from '@/components/CategoryPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { SplitEditor } from '@/features/split-rules/components/SplitEditor';
import { MINE, splitError, type SplitState } from '@/features/split-rules/lib/split-editor';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useCreatePlan } from '../hooks/useCreatePlan';
import { firstMonthFrom, planSummary } from '../lib/plan-math';
import {
  installmentCents,
  planFormDefaults,
  planFormSchema,
  toPlanBody,
  type PlanFormDefaults,
  type PlanFormValues,
} from '../schemas';
import { PlanSummary } from './PlanSummary';

/** Mensagens dos erros de BE-081. */
export const planErrors: ErrorMessageOverrides = {
  issues: {
    amount_required: t('installments.errors.amount_required'),
    start_required: t('installments.errors.start_required'),
    current_out_of_range: t('installments.errors.current_out_of_range'),
    account_archived: t('installments.errors.account_archived'),
  },
};

/** Campo da API → campo do formulário, para os erros do servidor. */
const FIELD_OF: Record<string, keyof PlanFormValues> = {
  installment_amount_cents: 'amount_cents',
  total_amount_cents: 'amount_cents',
  first_reference_month: 'first_month',
  current_reference_month: 'current_month',
};

export interface InstallmentPlanFormProps {
  /** Valores iniciais (quando vem do "É parcelado?" do lançamento, FE-051). */
  prefill: PlanFormDefaults;
  /** Mês do ciclo atual (`YYYY-MM-01`), ou o de hoje sem ciclo atual. */
  currentMonth: string;
  /** Há ciclo atual? Sem ele, "Começa agora" avisa que usa o mês de hoje. */
  hasOpenCycle: boolean;
  onDone: () => void;
}

/**
 * Compra parcelada ou empréstimo, nova ou antiga (FE-061). O valor vai como parcela ou total; o
 * início como "Começa agora", "Já estou pagando" (parcela N em mês M) ou "Começa em". O resumo
 * mostra antes de salvar o que a tela de Prestações vai mostrar depois. A divisão é só por regra
 * (`allowManual={false}`): o plano não aceita partes manuais (BE-081).
 */
export function InstallmentPlanForm({
  prefill,
  currentMonth,
  hasOpenCycle,
  onDone,
}: InstallmentPlanFormProps) {
  const create = useCreatePlan();
  const [split, setSplit] = useState<SplitState>(MINE);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: planFormDefaults(prefill, currentMonth),
  });
  const values = useWatch({ control }) as PlanFormValues;
  const amountMode = values.amount_mode;
  const startMode = values.start_mode;
  const perInstallment = installmentCents(values);
  const count = Number(values.installments_count);
  const validCount = Number.isInteger(count) && count >= 1 && count <= 480;

  /** Parcela e mês de onde o resumo olha, conforme o início escolhido. */
  const summary = (() => {
    if (perInstallment === null || !validCount) return null;
    if (startMode === 'paying') {
      const current = Number(values.current_installment);
      if (!/^\d{4}-\d{2}$/.test(values.current_month) || !(current >= 1) || current > count) {
        return null;
      }
      const reference = `${values.current_month}-01`;
      return planSummary({
        installmentCents: perInstallment,
        count,
        current,
        referenceMonth: reference,
        firstMonth: firstMonthFrom(reference, current),
      });
    }
    const first = startMode === 'now' ? currentMonth : `${values.first_month}-01`;
    if (startMode === 'starts' && !/^\d{4}-\d{2}$/.test(values.first_month)) return null;
    return planSummary({
      installmentCents: perInstallment,
      count,
      current: 1,
      referenceMonth: first,
      firstMonth: first,
    });
  })();

  const splitProblem = splitError(split, perInstallment);

  const onSubmit = handleSubmit(async (form) => {
    setFormError(null);
    if (splitProblem) return;
    try {
      const body = toPlanBody(form, {
        currentMonth,
        splitRuleId: split.mode === 'rule' ? split.ruleId : null,
      });
      const result = await create.mutateAsync({ id: crypto.randomUUID(), ...body });
      const name = result.plan.description;
      toast.success(
        result.generated_transactions > 0
          ? t('installments.form.createdWithInstallments', {
              name,
              count: result.generated_transactions,
            })
          : t('installments.form.created', { name }),
      );
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<string>(
        error,
        (name, err) => setError(FIELD_OF[name] ?? (name as keyof PlanFormValues), err),
        planErrors,
      );
      if (applied === 0) setFormError(errorMessage(error, planErrors));
    }
  });

  const computed = (() => {
    if (values.amount_cents === null || values.amount_cents <= 0 || !validCount) return null;
    if (amountMode === 'total' && perInstallment !== null) {
      return t('installments.form.fromTotal', {
        count,
        installment: formatMoney(perInstallment),
        product: formatMoney(perInstallment * count),
        total: formatMoney(values.amount_cents),
      });
    }
    return t('installments.form.fromInstallment', {
      count,
      installment: formatMoney(values.amount_cents),
      product: formatMoney(values.amount_cents * count),
    });
  })();

  return (
    <form
      noValidate
      aria-label={t('installments.form.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}

        <TextInput
          label={t('installments.form.description')}
          description={t('installments.form.descriptionHint')}
          placeholder={t('installments.form.descriptionPlaceholder')}
          required
          maxLength={140}
          data-autofocus
          autoComplete="off"
          error={errors.description?.message}
          {...register('description')}
        />

        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
          <Controller
            control={control}
            name="account_id"
            render={({ field }) => (
              <AccountPicker
                label={t('installments.form.account')}
                required
                value={field.value}
                onChange={(id) => field.onChange(id)}
                onBlur={field.onBlur}
                error={errors.account_id?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="category_id"
            render={({ field }) => (
              <CategoryPicker
                label={t('installments.form.category')}
                scope="expense"
                value={field.value}
                onChange={(id) => field.onChange(id)}
                onBlur={field.onBlur}
                error={errors.category_id?.message}
              />
            )}
          />
        </SimpleGrid>

        <Stack gap={6}>
          <Controller
            control={control}
            name="amount_mode"
            render={({ field }) => (
              <Input.Wrapper label={t('installments.form.amountMode')}>
                <SegmentedControl
                  fullWidth
                  value={field.value}
                  onChange={field.onChange}
                  data={(['installment', 'total'] as const).map((m) => ({
                    value: m,
                    label: t(`installments.form.amountModes.${m}`),
                  }))}
                />
              </Input.Wrapper>
            )}
          />
          <SimpleGrid cols={2} spacing="md" style={{ alignItems: 'start' }}>
            <Controller
              control={control}
              name="amount_cents"
              render={({ field }) => (
                <MoneyInput
                  label={t(`installments.form.amount.${amountMode}`)}
                  required
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  name={field.name}
                  error={errors.amount_cents?.message}
                />
              )}
            />
            <TextInput
              label={t('installments.form.count')}
              required
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              error={errors.installments_count?.message}
              {...register('installments_count')}
            />
          </SimpleGrid>
          {computed && (
            <Text size="sm" c="dimmed" aria-live="polite">
              {computed}
            </Text>
          )}
        </Stack>

        <Stack gap={6}>
          <Controller
            control={control}
            name="start_mode"
            render={({ field }) => (
              <Input.Wrapper label={t('installments.form.startMode')}>
                <SegmentedControl
                  fullWidth
                  value={field.value}
                  onChange={(v) => field.onChange(v)}
                  data={(['now', 'paying', 'starts'] as const).map((m) => ({
                    value: m,
                    label: t(`installments.form.startModes.${m}`),
                  }))}
                />
              </Input.Wrapper>
            )}
          />
          {startMode === 'now' && (
            <Text size="sm" c={hasOpenCycle ? 'dimmed' : 'orange.8'}>
              {hasOpenCycle
                ? t('installments.form.nowHint', { month: formatMonth(currentMonth) })
                : t('installments.form.nowNoCycle', { month: formatMonth(currentMonth) })}
            </Text>
          )}
          {startMode === 'paying' && (
            <SimpleGrid cols={2} spacing="md" style={{ alignItems: 'start' }}>
              <TextInput
                label={t('installments.form.current')}
                inputMode="numeric"
                maxLength={3}
                autoComplete="off"
                error={errors.current_installment?.message}
                {...register('current_installment')}
              />
              <TextInput
                type="month"
                label={t('installments.form.currentMonth')}
                error={errors.current_month?.message}
                {...register('current_month')}
              />
            </SimpleGrid>
          )}
          {startMode === 'starts' && (
            <TextInput
              type="month"
              label={t('installments.form.firstMonth')}
              error={errors.first_month?.message}
              {...register('first_month')}
              maw={220}
            />
          )}
        </Stack>

        <SplitEditor
          amountCents={perInstallment}
          value={split}
          onChange={setSplit}
          allowManual={false}
        />

        <TextInput
          type="date"
          label={t('installments.form.purchaseDate')}
          maw={220}
          error={errors.purchase_date?.message}
          {...register('purchase_date')}
        />

        {summary && <PlanSummary summary={summary} />}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" onClick={onDone}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending} disabled={splitProblem !== null}>
            {t('installments.form.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
