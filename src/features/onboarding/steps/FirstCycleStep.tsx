import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, SimpleGrid, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { byAccountOrder } from '@/features/accounts/order';
import { useSession } from '@/features/auth/session';
import { useCreateCycle } from '@/features/cycles/api';
import { useRecurringList } from '@/features/recurring/hooks/useRecurring';
import { t } from '@/i18n/pt-BR';
import { defaultLabel, formatMonth, todayIn } from '@/lib/dates';
import classes from '../components/Onboarding.module.css';
import { alignedToClosing, fullMonth } from '../lib/cycle-dates';
import { firstCycleSchema, type FirstCycleValues } from '../schemas';

/** Passo 5: o primeiro ciclo, já como atual. O nome sai das datas, como no backend. */
export function FirstCycleStep({ onBack }: { onBack: () => void }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const create = useCreateCycle();
  const accounts = useAccountList().data;
  const recurring = useRecurringList().data;
  const [aligned, setAligned] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [currentMonth] = useState(() => todayIn(user?.timezone).slice(0, 7));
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
    defaultValues: { month: currentMonth, ...fullMonth(`${currentMonth}-01`) },
  });
  const [month, start, end] = useWatch({ control, name: ['month', 'start_date', 'end_date'] });

  // O cartão principal é o primeiro da lista que tem dia de fechamento.
  const card = accounts
    ?.filter((a) => a.kind === 'credit_card' && a.archived_at === null && a.closing_day !== null)
    .sort(byAccountOrder)[0];

  const setDates = (nextMonth: string, align: boolean) => {
    if (!/^\d{4}-\d{2}$/.test(nextMonth)) return;
    const reference = `${nextMonth}-01`;
    const closing = align ? card?.closing_day : null;
    const dates = closing ? alignedToClosing(reference, closing) : fullMonth(reference);
    setValue('start_date', dates.start_date);
    setValue('end_date', dates.end_date);
    clearErrors(['start_date', 'end_date']);
  };

  const toggleAlign = () => {
    setAligned(!aligned);
    setDates(getValues('month'), !aligned);
  };

  const label = start && end && end >= start ? defaultLabel(start, end) : null;
  // Os recorrentes do passo 4 começam no mês corrente: num mês anterior, ficam de fora (BE-094).
  const lateStart = recurring?.items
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
  return (
    <form
      noValidate
      aria-label={t('onboarding.cycle.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        <TextInput
          type="month"
          label={t('cycles.create.month')}
          required
          error={errors.month?.message}
          {...monthField}
          onChange={(event) => {
            void monthField.onChange(event);
            setDates(event.currentTarget.value, aligned);
          }}
        />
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
        {card && (
          <Button
            variant="light"
            size="xs"
            style={{ alignSelf: 'flex-start' }}
            onClick={toggleAlign}
          >
            {aligned
              ? t('onboarding.cycle.fullMonth')
              : t('onboarding.cycle.align', { name: card.name, day: card.closing_day! })}
          </Button>
        )}
        <p className={classes.cycleName} aria-live="polite">
          {t('onboarding.cycle.label')} <span className={classes.cycleLabel}>{label ?? '—'}</span>
        </p>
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
