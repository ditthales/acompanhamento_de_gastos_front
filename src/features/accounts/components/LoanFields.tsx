import { Checkbox, Fieldset, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { Controller, useWatch, type Control, type FieldErrors } from 'react-hook-form';
import { MoneyInput } from '@/components/MoneyInput';
import { PlanSummary } from '@/features/installments/components/PlanSummary';
import { firstMonthFrom, planSummary } from '@/features/installments/lib/plan-math';
import type { Cycle } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import type { AccountFormData, AccountFormValues, LoanFormValues } from '../schemas';

export interface LoanFieldsProps {
  control: Control<AccountFormValues, unknown, AccountFormData>;
  errors: FieldErrors<AccountFormValues>['loan'];
  /** Mês da próxima parcela: o do ciclo atual ou, sem ele, o de hoje. */
  currentMonth: string;
  cycle: Cycle | undefined;
}

/** O que as parcelas digitadas viram, ou `null` enquanto falta preencher. */
function summaryOf(loan: LoanFormValues, month: string) {
  const count = Number(loan.installments_count);
  const current = Number(loan.current_installment);
  if (!loan.amount_cents || loan.amount_cents < 0) return null;
  if (!Number.isInteger(count) || count < 1 || count > 480) return null;
  if (!Number.isInteger(current) || current < 1 || current > count) return null;
  return planSummary({
    amounts: { installment_amount_cents: loan.amount_cents },
    count,
    current,
    referenceMonth: month,
    firstMonth: firstMonthFrom(month, current),
  });
}

/**
 * Parcelas do empréstimo no cadastro da conta (FE-124): são elas que entram nas despesas. O resto
 * (categoria, divisão, primeira parcela diferente) se ajusta depois em Prestações.
 */
export function LoanFields({ control, errors, currentMonth, cycle }: LoanFieldsProps) {
  const loan = useWatch({ control, name: 'loan' });
  const summary = summaryOf(loan, currentMonth);
  return (
    <Fieldset legend={t('accounts.loan.title')}>
      <Stack gap="md">
        <Text size="sm">{t('accounts.loan.body')}</Text>
        <Controller
          control={control}
          name="loan.fill"
          render={({ field }) => (
            <Checkbox
              label={t('accounts.loan.fill')}
              checked={field.value}
              onChange={(event) => field.onChange(event.currentTarget.checked)}
              onBlur={field.onBlur}
              name={field.name}
            />
          )}
        />
        {loan.fill ? (
          <>
            <SimpleGrid cols={2} spacing="md" style={{ alignItems: 'start' }}>
              <Controller
                control={control}
                name="loan.amount_cents"
                render={({ field }) => (
                  <MoneyInput
                    label={t('installments.form.amount.installment')}
                    required
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    error={errors?.amount_cents?.message}
                  />
                )}
              />
              <Controller
                control={control}
                name="loan.installments_count"
                render={({ field }) => (
                  <TextInput
                    label={t('installments.form.count')}
                    required
                    inputMode="numeric"
                    maxLength={3}
                    autoComplete="off"
                    error={errors?.installments_count?.message}
                    {...field}
                  />
                )}
              />
            </SimpleGrid>
            <Controller
              control={control}
              name="loan.current_installment"
              render={({ field }) => (
                <TextInput
                  label={t('accounts.loan.next')}
                  description={
                    cycle
                      ? t('accounts.loan.nextHint', { cycle: cycle.label })
                      : t('accounts.loan.nextHintNoCycle', { month: formatMonth(currentMonth) })
                  }
                  required
                  inputMode="numeric"
                  maxLength={3}
                  autoComplete="off"
                  error={errors?.current_installment?.message}
                  {...field}
                />
              )}
            />
            {summary && <PlanSummary summary={summary} />}
          </>
        ) : (
          <Text size="sm" c="orange.8">
            {t('accounts.loan.without')}
          </Text>
        )}
      </Stack>
    </Fieldset>
  );
}
