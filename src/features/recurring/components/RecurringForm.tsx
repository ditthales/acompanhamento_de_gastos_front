import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Input,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  TextInput,
} from '@mantine/core';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { AccountPicker, NOT_FOR_INCOME } from '@/components/AccountPicker';
import { CategoryPicker } from '@/components/CategoryPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PersonPicker } from '@/components/PersonPicker';
import { toast } from '@/components/Toast';
import { useAccounts } from '@/features/accounts/api';
import { useCategories } from '@/features/categories/api';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { t } from '@/i18n/pt-BR';
import { useCreateRecurring, useUpdateRecurring } from '../hooks/useRecurring';
import {
  changesTransactions,
  recurringChanges,
  recurringFormDefaults,
  recurringFormSchema,
  toRecurringFields,
  type RecurringFormData,
  type RecurringFormValues,
} from '../schemas';
import type { RecurringTemplate } from '../types';

/** Mensagens por campo dos erros desta tela (BE-091 e BE-092). */
export const recurringErrors: ErrorMessageOverrides = {
  issues: {
    income_cannot_be_split: t('recurring.errors.income_cannot_be_split'),
    income_on_credit_card: t('recurring.errors.income_on_credit_card'),
    archived_reference: t('recurring.errors.archived_reference'),
    category_scope_mismatch: t('recurring.errors.category_scope_mismatch'),
  },
};

/** Nome do campo da API → campo do formulário, para os erros do servidor. */
const FIELD_OF: Record<string, keyof RecurringFormValues> = {
  starts_on_month: 'starts_on',
  ends_on_month: 'ends_on',
};

/** Campos do formulário que mudam o lançamento gerado (pedem "Atualizar pendentes"). */
const TRANSACTION_FIELDS = [
  'type',
  'description',
  'amount_cents',
  'day_of_month',
  'account_id',
  'category_id',
  'counterparty_person_id',
  'split_rule_id',
] as const;

export interface RecurringFormProps {
  /** Item a editar; sem ele, cadastra um novo. */
  template?: RecurringTemplate | null;
  /** Mês de hoje (dia 1): início padrão de um item novo. */
  currentMonth: string;
  /** Valores iniciais de um item novo (sugestões do primeiro acesso, FE-014). */
  initial?: Partial<RecurringFormValues>;
  /**
   * Primeiro acesso (FE-014): sem pessoa, período nem "lançar também no ciclo atual". Ainda não há
   * ciclo, então vai `apply_to_open_cycles: false`, e o item começa em `currentMonth`.
   */
  compact?: boolean;
  onDone: () => void;
}

/**
 * Formulário de item recorrente (FE-024). Receita não tem regra de divisão. Criar oferece "Lançar
 * também no ciclo atual e nos planejados" (marcado); editar oferece "Atualizar também os
 * lançamentos pendentes" quando muda algo que vai para o lançamento.
 */
export function RecurringForm({
  template,
  currentMonth,
  initial,
  compact = false,
  onDone,
}: RecurringFormProps) {
  const create = useCreateRecurring();
  const update = useUpdateRecurring();
  const accounts = useAccounts().data;
  const categories = useCategories().data;
  const rules = useSplitRuleList().data;
  const [formError, setFormError] = useState<string | null>(null);
  const editing = Boolean(template);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, dirtyFields },
  } = useForm<RecurringFormValues, unknown, RecurringFormData>({
    resolver: zodResolver(recurringFormSchema),
    defaultValues: {
      ...recurringFormDefaults(template, currentMonth),
      ...initial,
      ...(compact ? { apply: false } : {}),
    },
  });
  const type = useWatch({ control, name: 'type' });
  const isIncome = type === 'income';
  const touchesTransactions = TRANSACTION_FIELDS.some((key) => dirtyFields[key]);

  const ruleOptions = useMemo(
    () =>
      (rules ?? [])
        .filter((r) => r.archived_at === null || r.id === template?.split_rule_id)
        .map((r) => ({ value: r.id, label: r.name })),
    [rules, template?.split_rule_id],
  );

  /** Trocar o tipo limpa o que não serve mais: categoria, regra e cartão (receita não os usa). */
  const onTypeChange = (next: 'expense' | 'income') => {
    setValue('type', next, { shouldDirty: true });
    const categoryId = getValues('category_id');
    const category = categories?.find((c) => c.id === categoryId);
    if (category && category.scope !== 'both' && category.scope !== next) {
      setValue('category_id', null, { shouldDirty: true });
    }
    if (next === 'income') {
      setValue('split_rule_id', null, { shouldDirty: true });
      const account = accounts?.find((a) => a.id === getValues('account_id'));
      if (account && NOT_FOR_INCOME.includes(account.kind)) {
        setValue('account_id', null, { shouldDirty: true });
      }
    }
  };

  /** No primeiro acesso a lista logo acima já mostra o que foi salvo: sem aviso. */
  const notify = (message: string) => {
    if (!compact) toast.success(message);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (template) {
        const changes = recurringChanges(template, values);
        if (Object.keys(changes).length === 0) {
          notify(t('recurring.saved', { name: values.description }));
        } else {
          const applyToPending = values.apply && changesTransactions(changes);
          const result = await update.mutateAsync({
            id: template.id,
            body: { ...changes, ...(applyToPending ? { apply_to_pending: true } : {}) },
          });
          notify(
            result.updated_transactions > 0
              ? t('recurring.savedWithTransactions', {
                  name: values.description,
                  count: result.updated_transactions,
                })
              : t('recurring.saved', { name: values.description }),
          );
        }
      } else {
        const result = await create.mutateAsync({
          ...toRecurringFields(values),
          apply_to_open_cycles: values.apply,
        });
        notify(
          result.generated_transactions > 0
            ? t('recurring.createdWithTransactions', {
                name: values.description,
                count: result.generated_transactions,
              })
            : t('recurring.created', { name: values.description }),
        );
      }
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<string>(
        error,
        (name, err) => setError(FIELD_OF[name] ?? (name as keyof RecurringFormValues), err),
        recurringErrors,
      );
      if (applied === 0) setFormError(errorMessage(error, recurringErrors));
    }
  });

  const title = template
    ? t('recurring.editTitle', { name: template.description })
    : t('recurring.newTitle');

  return (
    <form noValidate aria-label={title} onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}

        <Input.Wrapper label={t('recurring.fields.type')}>
          <SegmentedControl
            fullWidth
            value={type}
            onChange={(value) => onTypeChange(value)}
            data={[
              { value: 'expense', label: t('recurring.fields.types.expense') },
              { value: 'income', label: t('recurring.fields.types.income') },
            ]}
          />
        </Input.Wrapper>

        <TextInput
          label={t('recurring.fields.description')}
          placeholder={t(`recurring.fields.descriptionPlaceholder.${type}`)}
          required
          maxLength={140}
          data-autofocus
          autoComplete="off"
          error={errors.description?.message}
          {...register('description')}
        />

        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md" style={{ alignItems: 'end' }}>
          <Controller
            control={control}
            name="amount_cents"
            render={({ field }) => (
              <MoneyInput
                label={t('recurring.fields.amount')}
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
            label={t('recurring.fields.day')}
            description={t(`recurring.fields.dayHint.${type}`)}
            inputMode="numeric"
            maxLength={2}
            autoComplete="off"
            error={errors.day_of_month?.message}
            {...register('day_of_month')}
          />
        </SimpleGrid>

        <Controller
          control={control}
          name="account_id"
          render={({ field }) => (
            <AccountPicker
              label={t('recurring.fields.account')}
              description={isIncome ? t('recurring.fields.accountIncomeHint') : undefined}
              excludeKinds={isIncome ? NOT_FOR_INCOME : undefined}
              clearable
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
              label={t('recurring.fields.category')}
              scope={type}
              value={field.value}
              onChange={(id) => field.onChange(id)}
              onBlur={field.onBlur}
              error={errors.category_id?.message}
            />
          )}
        />
        {!compact && (
          <Controller
            control={control}
            name="counterparty_person_id"
            render={({ field }) => (
              <PersonPicker
                label={isIncome ? t('recurring.fields.payer') : t('recurring.fields.beneficiary')}
                description={
                  isIncome ? t('recurring.fields.payerHint') : t('recurring.fields.beneficiaryHint')
                }
                excludeSelf
                clearable
                value={field.value}
                onChange={(id) => field.onChange(id)}
                error={errors.counterparty_person_id?.message}
              />
            )}
          />
        )}
        {!isIncome && !(compact && ruleOptions.length === 0) && (
          <Controller
            control={control}
            name="split_rule_id"
            render={({ field }) => (
              <Select
                label={t('recurring.fields.splitRule')}
                description={t('recurring.fields.splitRuleHint')}
                placeholder={t('recurring.fields.splitRulePlaceholder')}
                data={ruleOptions}
                clearable
                searchable
                value={field.value}
                onChange={(id) => field.onChange(id)}
                error={errors.split_rule_id?.message}
              />
            )}
          />
        )}

        {!compact && (
          <SimpleGrid cols={2} spacing="md" style={{ alignItems: 'end' }}>
            <TextInput
              type="month"
              label={t('recurring.fields.startsOn')}
              required
              error={errors.starts_on?.message}
              {...register('starts_on')}
            />
            <TextInput
              type="month"
              label={t('recurring.fields.endsOn')}
              description={t('recurring.fields.endsOnHint')}
              error={errors.ends_on?.message}
              {...register('ends_on')}
            />
          </SimpleGrid>
        )}

        {!compact && !editing && (
          <Checkbox
            label={t('recurring.fields.applyToOpen')}
            description={t('recurring.fields.applyToOpenHint')}
            {...register('apply')}
          />
        )}
        {!compact && editing && touchesTransactions && (
          <Checkbox
            label={t('recurring.fields.applyToPending')}
            description={t('recurring.fields.applyToPendingHint')}
            {...register('apply')}
          />
        )}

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
