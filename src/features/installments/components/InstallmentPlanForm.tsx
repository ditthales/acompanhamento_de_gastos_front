import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Checkbox,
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
import {
  applyFieldErrors,
  errorMessage,
  isApiError,
  type ErrorMessageOverrides,
} from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { CategoryPicker } from '@/components/CategoryPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PersonPicker } from '@/components/PersonPicker';
import { toast } from '@/components/Toast';
import { useAccounts } from '@/features/accounts/api';
import { useCategories } from '@/features/categories/api';
import { SplitEditor } from '@/features/split-rules/components/SplitEditor';
import {
  MINE,
  splitChange,
  splitError,
  splitStateFrom,
  toSplitBody,
  type SplitState,
} from '@/features/split-rules/lib/split-editor';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useCreatePlan } from '../hooks/useCreatePlan';
import { useUpdatePlan } from '../hooks/useUpdatePlan';
import { amountsText, firstMonthFrom, planSummary, sumOf } from '../lib/plan-math';
import {
  amountsProblem,
  planFormDefaults,
  planFormFromPlan,
  planFormSchema,
  resolvedAmounts,
  toPlanBody,
  toPlanChanges,
  type EditablePlan,
  type PlanFormDefaults,
  type PlanFormValues,
  type PlanType,
} from '../schemas';
import type { UpdatedInstallmentPlan } from '../types';
import { PlanSummary } from './PlanSummary';

/** Mensagens dos erros de BE-081. */
export const planErrors: ErrorMessageOverrides = {
  issues: {
    total_too_small: t('installments.errors.total_too_small'),
    installments_do_not_match_total: t(
      'installments.errors.installments_do_not_match_total_generic',
    ),
    amount_required: t('installments.errors.amount_required'),
    start_required: t('installments.errors.start_required'),
    current_out_of_range: t('installments.errors.current_out_of_range'),
    account_archived: t('installments.errors.account_archived'),
    plan_cancelled: t('installments.errors.plan_cancelled'),
    archived_reference: t('installments.errors.archived_reference'),
    category_scope_mismatch: t('installments.errors.category_scope_mismatch'),
    person_required: t('installments.errors.person_required'),
    self_person: t('installments.errors.self_person'),
    person_on_credit_card: t('installments.errors.person_on_credit_card'),
  },
};

/**
 * D-002 do backend: o novo mês inicial daria a uma parcela de ciclo aberto o número de outra que já
 * está num ciclo fechado. O `details` traz o `installment_number`, que entra na mensagem.
 */
function errorsFor(error: unknown): ErrorMessageOverrides {
  const detail = isApiError(error)
    ? error.details.find((d) => d.issue === 'installment_number_in_closed_cycle')
    : undefined;
  if (!detail) return planErrors;
  const number = (detail as { installment_number?: unknown }).installment_number;
  return {
    issues: {
      ...planErrors.issues,
      installment_number_in_closed_cycle:
        typeof number === 'number'
          ? t('installments.errors.installment_number_in_closed_cycle', { number })
          : t('installments.errors.installment_number_in_closed_cycle_generic'),
    },
  };
}

/** Campo da API → campo do formulário, para os erros do servidor. */
const FIELD_OF: Record<string, keyof PlanFormValues> = {
  installment_amount_cents: 'amount_cents',
  total_amount_cents: 'amount_cents',
  first_installment_amount_cents: 'first_amount_cents',
  first_reference_month: 'first_month',
  current_reference_month: 'current_month',
};

export interface InstallmentPlanFormProps {
  /** Valores iniciais (quando vem do "É parcelado?" do lançamento, FE-051). */
  prefill?: PlanFormDefaults;
  /** Edição (FE-062): o plano que o formulário corrige; o `PATCH` leva só o que mudou. */
  plan?: EditablePlan & { id: string; counterparty_person_name?: string | null };
  /** Mês do ciclo atual (`YYYY-MM-01`), ou o de hoje sem ciclo atual. */
  currentMonth: string;
  /** Há ciclo atual? Sem ele, "Começa agora" avisa que usa o mês de hoje. */
  hasOpenCycle: boolean;
  /** "Eu pago" ou "Eu recebo" trocado no formulário, para o título do diálogo. */
  onTypeChange?: (type: PlanType) => void;
  onDone: () => void;
}

/**
 * Compra parcelada ou empréstimo, nova ou antiga (FE-061). O valor vai como parcela ou total; o
 * início como "Começa agora", "Já estou pagando" (parcela N em mês M) ou "Começa em". O resumo
 * mostra antes de salvar o que a tela de Prestações vai mostrar depois. As partes da divisão manual
 * são de cada parcela (BE-169).
 *
 * "Eu recebo" (FE-135) é o que uma pessoa me paga: ela entra no lugar do local, com o dia combinado, e
 * não há divisão. O tipo não muda na edição.
 *
 * "Para quem" (FE-136) é a pessoa a quem devolvo o dinheiro. Com ela, o local é opcional e há o dia
 * combinado; no cartão não vale, porque quem se paga é a fatura.
 */
export function InstallmentPlanForm({
  prefill = {},
  plan: currentPlan,
  currentMonth,
  hasOpenCycle,
  onTypeChange,
  onDone,
}: InstallmentPlanFormProps) {
  // Como estava ao abrir (FE-152): se mudar em outro aparelho, só vai no salvar o que se mexeu aqui.
  const [plan] = useState(currentPlan);
  const create = useCreatePlan();
  const update = useUpdatePlan(plan?.id ?? '');
  const editing = plan !== undefined;
  const [initialSplit] = useState<SplitState>(() =>
    plan ? splitStateFrom(plan, plan.installment_amount_cents) : MINE,
  );
  const [split, setSplit] = useState(initialSplit);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    clearErrors,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: plan
      ? planFormFromPlan(plan, currentMonth)
      : planFormDefaults(prefill, currentMonth),
  });
  const values = useWatch({ control }) as PlanFormValues;
  const income = values.type === 'income';
  const categories = useCategories().data;
  const accounts = useAccounts().data;
  const isCard =
    !income && accounts?.find((a) => a.id === values.account_id)?.kind === 'credit_card';
  const hasPerson = values.counterparty_person_id !== null;
  const amountMode = values.amount_mode;
  const startMode = values.start_mode;
  const resolved = resolvedAmounts(values);
  const amounts = resolved?.ok ? resolved.amounts : null;
  const perInstallment = amounts?.installment_amount_cents ?? null;
  const count = Number(values.installments_count);
  const validCount = Number.isInteger(count) && count >= 1 && count <= 480;

  /** Parcela e mês de onde o resumo olha, conforme o início escolhido. */
  const summary = (() => {
    if (amounts === null || !validCount) return null;
    if (startMode === 'paying') {
      const current = Number(values.current_installment);
      if (!/^\d{4}-\d{2}$/.test(values.current_month) || !(current >= 1) || current > count) {
        return null;
      }
      const reference = `${values.current_month}-01`;
      return planSummary({
        amounts,
        count,
        current,
        referenceMonth: reference,
        firstMonth: firstMonthFrom(reference, current),
      });
    }
    const first = startMode === 'now' ? currentMonth : `${values.first_month}-01`;
    if (startMode === 'starts' && !/^\d{4}-\d{2}$/.test(values.first_month)) return null;
    return planSummary({
      amounts,
      count,
      current: 1,
      referenceMonth: first,
      firstMonth: first,
    });
  })();

  const splitProblem = income ? null : splitError(split, perInstallment);

  /** A categoria de um tipo pode não servir para o outro. */
  const changeType = (next: PlanType) => {
    setValue('type', next);
    // "Quem paga" e "Para quem" são o mesmo campo, em sentidos opostos.
    setValue('counterparty_person_id', null);
    setValue('due_day', '');
    clearErrors(['account_id', 'counterparty_person_id', 'due_day', 'category_id']);
    const category = categories?.find((c) => c.id === getValues('category_id'));
    if (category && category.scope !== 'both' && category.scope !== next) {
      setValue('category_id', null);
    }
    onTypeChange?.(next);
  };

  /** "Para quem": sem a pessoa, não há dia combinado. */
  const choosePerson = (id: string | null) => {
    setValue('counterparty_person_id', id);
    if (id === null) setValue('due_day', '');
    clearErrors(['account_id', 'counterparty_person_id', 'due_day']);
  };

  const onSubmit = handleSubmit(async (form) => {
    setFormError(null);
    if (splitProblem) return;
    const installment = perInstallment ?? 0;
    try {
      if (plan) {
        const changes = toPlanChanges(form, plan, {
          currentMonth,
          split: income
            ? {}
            : splitChange(
                { state: initialSplit, amountCents: plan.installment_amount_cents },
                { state: split, amountCents: installment },
              ),
        });
        if (Object.keys(changes).length === 0) {
          toast.success(t('installments.edit.unchanged'));
          onDone();
          return;
        }
        const result = await update.mutateAsync(changes);
        toast.success(
          t('installments.edit.saved', {
            name: result.plan.description,
            counts: syncCounts(result),
          }),
        );
        onDone();
        return;
      }
      const body = toPlanBody(form, {
        currentMonth,
        split: toSplitBody(split, installment, 'create'),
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
      const overrides = errorsFor(error);
      // O mês inicial errado aparece no campo de início que o usuário está usando.
      const fieldOf = (name: string): keyof PlanFormValues | null => {
        // A divisão não é um campo do formulário: o motivo vai no aviso do topo.
        if (/^(shares|split_rule_id)/.test(name)) return null;
        if (name !== 'first_reference_month')
          return FIELD_OF[name] ?? (name as keyof PlanFormValues);
        if (form.start_mode === 'paying') return 'current_month';
        return form.start_mode === 'starts' ? 'first_month' : null;
      };
      const applied = applyFieldErrors<string>(
        error,
        (name, err) => {
          const field = fieldOf(name);
          if (field) setError(field, err);
          else setFormError(err.message);
        },
        overrides,
      );
      if (applied === 0) setFormError(errorMessage(error, overrides));
    }
  });

  const computed =
    amounts && validCount
      ? t('installments.amounts.sum', {
          parts: amountsText(amounts, count),
          total: formatMoney(sumOf(amounts, count)),
        })
      : null;
  const suggestion =
    resolved && !resolved.ok && resolved.issue === 'installments_do_not_match_total'
      ? resolved.suggestion.first_installment_amount_cents
      : null;
  const showFirst = count !== 1;
  const differs = values.first_different && showFirst;

  const createTitle = t(income ? 'installments.income.newPlan' : 'installments.form.title');

  return (
    <form
      noValidate
      aria-label={editing ? t('installments.edit.title') : createTitle}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        {editing && (
          <Alert color="blue" variant="light">
            {t('installments.edit.notice')}
          </Alert>
        )}

        {!editing && (
          <SegmentedControl
            fullWidth
            aria-label={t('installments.types.label')}
            value={values.type}
            onChange={(v) => changeType(v)}
            data={(['expense', 'income'] as const).map((type) => ({
              value: type,
              label: t(`installments.types.${type}`),
            }))}
          />
        )}

        <TextInput
          label={t('installments.form.description')}
          description={t('installments.form.descriptionHint')}
          placeholder={t(
            income
              ? 'installments.income.form.descriptionPlaceholder'
              : 'installments.form.descriptionPlaceholder',
          )}
          required
          maxLength={140}
          data-autofocus
          autoComplete="off"
          error={errors.description?.message}
          {...register('description')}
        />

        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md" style={{ alignItems: 'start' }}>
          {income ? (
            <Controller
              key="person"
              control={control}
              name="counterparty_person_id"
              render={({ field }) => (
                <PersonPicker
                  label={t('installments.income.person')}
                  placeholder={
                    // Arquivada não está nas opções: o nome aparece no lugar.
                    plan?.counterparty_person_name ?? undefined
                  }
                  required
                  excludeSelf
                  value={field.value}
                  onChange={(id) => field.onChange(id)}
                  onBlur={field.onBlur}
                  error={errors.counterparty_person_id?.message}
                />
              )}
            />
          ) : (
            <Controller
              key="account"
              control={control}
              name="account_id"
              render={({ field }) => (
                <AccountPicker
                  label={t('installments.form.account')}
                  description={hasPerson ? t('installments.form.accountWithPerson') : undefined}
                  inputWrapperOrder={['label', 'input', 'description', 'error']}
                  required={!hasPerson}
                  clearable={hasPerson}
                  value={field.value}
                  onChange={(id, account) => {
                    field.onChange(id);
                    if (account?.kind === 'credit_card') choosePerson(null);
                  }}
                  onBlur={field.onBlur}
                  error={errors.account_id?.message}
                />
              )}
            />
          )}
          {!income && (
            <Controller
              key="beneficiary"
              control={control}
              name="counterparty_person_id"
              render={({ field }) => (
                <PersonPicker
                  label={t('installments.form.beneficiary')}
                  placeholder={
                    // Arquivada não está nas opções: o nome aparece no lugar.
                    (hasPerson && plan?.counterparty_person_name) || undefined
                  }
                  description={t(
                    isCard
                      ? 'installments.form.beneficiaryOnCard'
                      : 'installments.form.beneficiaryHint',
                  )}
                  inputWrapperOrder={['label', 'input', 'description', 'error']}
                  disabled={isCard}
                  excludeSelf
                  clearable
                  value={field.value}
                  onChange={choosePerson}
                  onBlur={field.onBlur}
                  error={errors.counterparty_person_id?.message}
                />
              )}
            />
          )}
          <Controller
            control={control}
            name="category_id"
            render={({ field }) => (
              <CategoryPicker
                label={t('installments.form.category')}
                scope={values.type}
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
                  label={t(
                    amountMode === 'installment' && differs
                      ? 'installments.form.amount.others'
                      : income && amountMode === 'total'
                        ? 'installments.income.form.total'
                        : `installments.form.amount.${amountMode}`,
                  )}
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
          {showFirst && (
            <Checkbox
              label={t('installments.form.firstDifferent')}
              {...register('first_different')}
            />
          )}
          {differs && (
            <Controller
              control={control}
              name="first_amount_cents"
              render={({ field }) => (
                <MoneyInput
                  label={t('installments.form.firstAmount')}
                  required
                  maw={220}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  name={field.name}
                  error={suggestion === null ? errors.first_amount_cents?.message : undefined}
                />
              )}
            />
          )}
          <div aria-live="polite">
            {computed && (
              <Text size="sm" c="dimmed">
                {computed}
              </Text>
            )}
            {resolved && !resolved.ok && suggestion !== null && (
              <Group gap="xs">
                <Text size="sm" c="red" style={{ flex: '1 1 240px' }}>
                  {amountsProblem(resolved)}
                </Text>
                <Button
                  size="xs"
                  variant="light"
                  onClick={() =>
                    setValue('first_amount_cents', suggestion, { shouldValidate: true })
                  }
                >
                  {t('installments.form.useSuggestion', { amount: formatMoney(suggestion) })}
                </Button>
              </Group>
            )}
          </div>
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
                    label: t(
                      income && m === 'paying'
                        ? 'installments.income.form.receiving'
                        : `installments.form.startModes.${m}`,
                    ),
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

        {!income && (
          <SplitEditor
            amountCents={perInstallment}
            value={split}
            onChange={setSplit}
            manualHint={t(
              differs
                ? 'installments.form.manualSplitFirstDifferent'
                : 'installments.form.manualSplit',
            )}
          />
        )}

        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md" style={{ alignItems: 'start' }}>
          {(income || hasPerson) && (
            <TextInput
              label={t('installments.income.form.day')}
              description={t('installments.income.form.dayHint')}
              inputWrapperOrder={['label', 'input', 'description', 'error']}
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              error={errors.due_day?.message}
              {...register('due_day')}
            />
          )}
          <TextInput
            type="date"
            label={t(
              income ? 'installments.income.form.purchaseDate' : 'installments.form.purchaseDate',
            )}
            error={errors.purchase_date?.message}
            {...register('purchase_date')}
          />
        </SimpleGrid>

        {summary && <PlanSummary summary={summary} income={income} />}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" onClick={onDone}>
            {t('actions.cancel')}
          </Button>
          <Button
            type="submit"
            loading={create.isPending || update.isPending}
            disabled={splitProblem !== null}
          >
            {t(
              editing
                ? 'installments.edit.save'
                : income
                  ? 'installments.income.form.save'
                  : 'installments.form.save',
            )}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** "2 atualizadas, 1 criada, 0 removidas": o que o `PATCH` mudou nas parcelas (BE-083). */
function syncCounts({ updated, created, deleted }: UpdatedInstallmentPlan): string {
  const part = (key: 'updated' | 'created' | 'deleted', n: number) =>
    t(`installments.edit.counts.${key}.${n === 1 ? 'one' : 'other'}`, { n });
  return [part('updated', updated), part('created', created), part('deleted', deleted)].join(', ');
}
