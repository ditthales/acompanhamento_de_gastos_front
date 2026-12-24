import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Center,
  Checkbox,
  Group,
  Loader,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router';
import {
  applyFieldErrors,
  errorMessage,
  isApiError,
  type ErrorMessageOverrides,
} from '@/api/errors';
import { toast } from '@/components/Toast';
import { useAccounts } from '@/features/accounts/api';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { defaultLabel, toIsoDate } from '@/lib/dates';
import { useCreateCycle, useCycle, useRecentCycles } from '../api';
import { defaultDates, defaultEnd, defaultReferenceMonth } from '../lib/cycle-defaults';
import {
  newCycleSchema,
  toCreateCycleBody,
  type NewCycleData,
  type NewCycleValues,
} from '../schemas';
import type { Cycle } from '../types';

/** Valor de `?dialog=` que abre este diálogo (de qualquer tela, como os outros diálogos). */
export const NEW_CYCLE_DIALOG = 'novo-ciclo';

const createErrors: ErrorMessageOverrides = {
  codes: {
    CYCLE_OVERLAP: t('cycles.create.errors.CYCLE_OVERLAP'),
    REFERENCE_MONTH_TAKEN: t('cycles.create.errors.REFERENCE_MONTH_TAKEN'),
  },
};

const todayIso = () => {
  const now = new Date();
  return toIsoDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
};

/**
 * "Novo ciclo" (FE-031), o "duplicar a aba" da planilha. Abre com `?dialog=novo-ciclo` (e
 * `&mes=YYYY-MM` para vir com o mês escolhido, usado por FE-051). Fica montado no `Layout`.
 */
export function NewCycleDialog() {
  const [params, setParams] = useSearchParams();
  const opened = params.get('dialog') === NEW_CYCLE_DIALOG;
  const month = params.get('mes');
  const recent = useRecentCycles();

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        next.delete('mes');
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('cycles.create.title')}
      size="md"
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened &&
        (recent.data ? (
          <NewCycleForm
            cycles={recent.data}
            month={month && /^\d{4}-\d{2}$/.test(month) ? month : null}
            onClose={close}
          />
        ) : recent.isError ? (
          <Text role="alert">{errorMessage(recent.error)}</Text>
        ) : (
          <Center py="lg">
            <Loader aria-label={t('app.loading')} />
          </Center>
        ))}
    </Modal>
  );
}

function NewCycleForm({
  cycles,
  month,
  onClose,
}: {
  cycles: Cycle[];
  month: string | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const create = useCreateCycle();
  const workspace = useWorkspace();
  const accounts = useAccounts();
  const openId = workspace.data?.open_cycle_id ?? null;
  const current = useCycle(openId).data ?? null;
  const [formError, setFormError] = useState<string | null>(null);
  const [openExists, setOpenExists] = useState(false);
  /** O usuário mexeu no nome: as datas deixam de recalcular o rótulo. */
  const labelTouched = useRef(false);
  /** O usuário escolheu o fim: o início deixa de levá-lo junto (FE-118). */
  const endTouched = useRef(false);

  const initialMonth = month ? `${month}-01` : defaultReferenceMonth(cycles, todayIso());
  const initial = defaultDates(cycles, initialMonth);

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    control,
    formState: { errors },
  } = useForm<NewCycleValues, unknown, NewCycleData>({
    resolver: zodResolver(newCycleSchema),
    defaultValues: {
      month: initialMonth.slice(0, 7),
      start_date: initial.start_date,
      end_date: initial.end_date,
      label: initial.label,
      make_current: false,
    },
  });

  const makeCurrent = useWatch({ control, name: 'make_current' });
  const cards = accounts.data?.filter((a) => a.kind === 'credit_card').length ?? 0;

  const relabel = () => {
    if (labelTouched.current) return;
    const { start_date, end_date } = getValues();
    if (start_date && end_date && end_date >= start_date) {
      setValue('label', defaultLabel(start_date, end_date), { shouldValidate: false });
    }
  };

  const onMonthChange = (value: string) => {
    if (!/^\d{4}-\d{2}$/.test(value)) return;
    const next = defaultDates(cycles, `${value}-01`);
    endTouched.current = false;
    setValue('start_date', next.start_date);
    setValue('end_date', next.end_date);
    relabel();
  };

  const submit = async (values: NewCycleData, closeCurrent: boolean) => {
    setFormError(null);
    setOpenExists(false);
    try {
      const result = await create.mutateAsync(toCreateCycleBody(values, closeCurrent));
      const { recurring_transactions, installment_transactions, carryovers, goal_contributions } =
        result.generated;
      const created = t('cycles.create.created', {
        label: result.cycle.label,
        recurring: recurring_transactions,
        installments: installment_transactions,
      });
      const carriedIn =
        carryovers === 1
          ? t('cycles.create.carriedIn.one')
          : t('cycles.create.carriedIn.other', { count: carryovers });
      const contributions =
        goal_contributions === 1
          ? t('cycles.create.contributions.one')
          : t('cycles.create.contributions.other', { count: goal_contributions });
      toast.success(
        [created, goal_contributions > 0 && contributions, carryovers > 0 && carriedIn]
          .filter(Boolean)
          .join(' '),
      );
      onClose();
      void navigate(`/ciclos/${encodeURIComponent(result.cycle.id)}`);
    } catch (error) {
      if (!isApiError(error)) {
        setFormError(errorMessage(error));
        return;
      }
      if (error.code === 'OPEN_CYCLE_EXISTS') {
        setOpenExists(true);
        return;
      }
      if (error.code === 'CYCLE_OVERLAP') {
        const message = t('cycles.create.errors.CYCLE_OVERLAP');
        setError('start_date', { type: 'server', message });
        setError('end_date', { type: 'server', message });
        return;
      }
      if (error.code === 'REFERENCE_MONTH_TAKEN') {
        setError('month', {
          type: 'server',
          message: t('cycles.create.errors.REFERENCE_MONTH_TAKEN'),
        });
        return;
      }
      const applied = applyFieldErrors<keyof NewCycleValues>(error, setError, createErrors);
      if (applied === 0) setFormError(errorMessage(error, createErrors));
    }
  };

  // Com ciclo atual conhecido, "Tornar atual" já pede para fechá-lo (o aviso fica visível).
  const onSubmit = handleSubmit((values) => submit(values, openId !== null));
  const onCloseAndOpen = handleSubmit((values) => submit(values, true));

  const explain =
    cards === 0
      ? t('cycles.create.explain.none')
      : cards === 1
        ? t('cycles.create.explain.one')
        : t('cycles.create.explain.other', { count: cards });

  const monthField = register('month');
  const startField = register('start_date');
  const endField = register('end_date');
  const labelField = register('label');

  return (
    <form
      noValidate
      aria-label={t('cycles.create.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {explain}
        </Text>
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          type="month"
          label={t('cycles.create.month')}
          description={t('cycles.create.monthHint')}
          required
          data-autofocus
          error={errors.month?.message}
          {...monthField}
          onChange={(event) => {
            void monthField.onChange(event);
            onMonthChange(event.currentTarget.value);
          }}
        />
        <Stack gap={6}>
          <SimpleGrid cols={2} spacing="sm">
            <TextInput
              type="date"
              label={t('cycles.create.start')}
              required
              error={errors.start_date?.message}
              {...startField}
              onChange={(event) => {
                void startField.onChange(event);
                const { value } = event.currentTarget;
                if (value && !endTouched.current) setValue('end_date', defaultEnd(value));
                relabel();
              }}
            />
            <TextInput
              type="date"
              label={t('cycles.create.end')}
              required
              error={errors.end_date?.message}
              {...endField}
              onChange={(event) => {
                endTouched.current = true;
                void endField.onChange(event);
                relabel();
              }}
            />
          </SimpleGrid>
          <Text size="sm" c="dimmed">
            {t('cycles.salaryPeriod')}
          </Text>
        </Stack>
        <TextInput
          label={t('cycles.create.label')}
          description={t('cycles.create.labelHint')}
          required
          maxLength={40}
          autoComplete="off"
          error={errors.label?.message}
          {...labelField}
          onChange={(event) => {
            labelTouched.current = true;
            void labelField.onChange(event);
          }}
        />
        <Checkbox
          label={t('cycles.create.makeCurrent')}
          description={t('cycles.create.makeCurrentHint')}
          {...register('make_current')}
        />
        {makeCurrent && current && (
          <Alert
            color="orange"
            variant="light"
            icon={<IconAlertTriangle size={18} aria-hidden="true" />}
          >
            {t('cycles.create.closesCurrent', { label: current.label })}
          </Alert>
        )}
        {openExists && (
          <Alert color="orange" role="alert">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{t('cycles.create.openExists')}</Text>
              <Button
                size="compact-sm"
                color="orange"
                loading={create.isPending}
                onClick={() => void onCloseAndOpen()}
              >
                {t('cycles.create.closeAndOpen')}
              </Button>
            </Stack>
          </Alert>
        )}
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t('cycles.create.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
