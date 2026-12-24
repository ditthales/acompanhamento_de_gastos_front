import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, SimpleGrid, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useSession } from '@/features/auth/session';
import { useCreateCycle } from '@/features/cycles/api';
import { useRecurringList } from '@/features/recurring/hooks/useRecurring';
import { t } from '@/i18n/pt-BR';
import { defaultLabel, formatDate, formatMonth, todayIn } from '@/lib/dates';
import classes from '../components/Onboarding.module.css';
import { fromPayday, suggestedPayday, upcomingDues } from '../lib/cycle-dates';
import { firstCycleSchema, type FirstCycleValues } from '../schemas';

/**
 * Passo 5: o primeiro ciclo, já como atual (FE-117). O período sai do dia do salário, e a lista
 * mostra em que data cai cada conta já cadastrada, antes de criar. O nome sai das datas.
 */
export function FirstCycleStep({ onBack }: { onBack: () => void }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const create = useCreateCycle();
  const accounts = useAccountList().data ?? [];
  const recurring = useRecurringList().data?.items ?? [];
  const [formError, setFormError] = useState<string | null>(null);

  const [currentMonth] = useState(() => todayIn(user?.timezone).slice(0, 7));
  const [initialPayday] = useState(() => suggestedPayday(recurring));
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<FirstCycleValues>({
    resolver: zodResolver(firstCycleSchema),
    defaultValues: {
      month: currentMonth,
      payday: String(initialPayday),
      ...fromPayday(`${currentMonth}-01`, initialPayday),
    },
  });
  const [month, start, end] = useWatch({ control, name: ['month', 'start_date', 'end_date'] });

  /** O mês e o dia do salário refazem o período; valores incompletos esperam. */
  const setDates = () => {
    const { month: nextMonth, payday } = getValues();
    const day = Number(payday);
    if (!/^\d{4}-\d{2}$/.test(nextMonth) || !Number.isInteger(day) || day < 1 || day > 31) return;
    const dates = fromPayday(`${nextMonth}-01`, day);
    setValue('start_date', dates.start_date);
    setValue('end_date', dates.end_date);
    clearErrors(['start_date', 'end_date']);
  };

  const period = start && end && end >= start ? { start_date: start, end_date: end } : null;
  const label = period ? defaultLabel(start, end) : null;
  const dues = period && month ? upcomingDues(period, `${month}-01`, accounts, recurring) : [];
  // Os recorrentes do passo 4 começam no mês corrente: num mês anterior, ficam de fora (BE-094).
  const lateStart = recurring
    .filter((r) => r.archived_at === null && month && r.starts_on_month > `${month}-01`)
    .map((r) => r.starts_on_month)
    .sort()[0];

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { cycle, generated } = await create.mutateAsync({
        reference_month: `${values.month}-01`,
        start_date: values.start_date,
        end_date: values.end_date,
        label: defaultLabel(values.start_date, values.end_date),
        status: 'open',
        close_current: false,
      });
      const count = generated.recurring_transactions;
      toast.success(
        count === 0
          ? t('onboarding.cycle.created')
          : count === 1
            ? t('onboarding.cycle.createdOne')
            : t('onboarding.cycle.createdMany', { count }),
      );
      void navigate(`/ciclos/${encodeURIComponent(cycle.id)}`, { replace: true });
    } catch (error) {
      const applied = applyFieldErrors<keyof FirstCycleValues | 'reference_month'>(
        error,
        (name, err) => setError(name === 'reference_month' ? 'month' : name, err),
      );
      if (applied === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  const monthField = register('month');
  const paydayField = register('payday');
  return (
    <form
      noValidate
      aria-label={t('onboarding.cycle.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        <SimpleGrid cols={2} spacing="sm">
          <TextInput
            label={t('onboarding.cycle.payday')}
            inputMode="numeric"
            maxLength={2}
            autoComplete="off"
            required
            error={errors.payday?.message}
            {...paydayField}
            onChange={(event) => {
              void paydayField.onChange(event);
              setDates();
            }}
          />
          <TextInput
            type="month"
            label={t('cycles.create.month')}
            required
            error={errors.month?.message}
            {...monthField}
            onChange={(event) => {
              void monthField.onChange(event);
              setDates();
            }}
          />
        </SimpleGrid>
        <SimpleGrid cols={2} spacing="sm">
          <TextInput
            type="date"
            label={t('cycles.create.start')}
            required
            error={errors.start_date?.message}
            {...register('start_date')}
          />
          <TextInput
            type="date"
            label={t('cycles.create.end')}
            required
            error={errors.end_date?.message}
            {...register('end_date')}
          />
        </SimpleGrid>
        <div className={classes.cycleCard}>
          <p className={classes.cycleName} aria-live="polite">
            {t('onboarding.cycle.label')} <span className={classes.cycleLabel}>{label ?? '—'}</span>
          </p>
          {period && (
            <p className={classes.cyclePeriod}>
              {t('onboarding.cycle.effect', {
                start: formatDate(period.start_date),
                end: formatDate(period.end_date),
              })}
            </p>
          )}
          {dues.length > 0 && (
            <dl className={classes.dues} aria-label={t('onboarding.cycle.dues')}>
              {dues.map((due) => (
                <div key={due.id} className={classes.due}>
                  <dt>{due.name}</dt>
                  <dd>{formatDate(due.date).slice(0, 5)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {lateStart && (
          <Alert color="orange" variant="light">
            {t('onboarding.cycle.recurringLater', { month: formatMonth(lateStart) })}
          </Alert>
        )}
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <Group justify="space-between" mt="sm">
          <Button variant="default" onClick={onBack}>
            {t('onboarding.back')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t('onboarding.cycle.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
