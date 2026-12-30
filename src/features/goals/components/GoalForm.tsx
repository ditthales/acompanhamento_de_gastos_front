import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  ColorInput,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { ACCOUNT_SWATCHES } from '@/features/accounts/schemas';
import { useSession } from '@/features/auth/session';
import { useCycle } from '@/features/cycles/api';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatMonth, todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useCreateGoal, useUpdateGoal } from '../api';
import { suggestContribution } from '../lib/suggestion';
import {
  changesPlan,
  goalChanges,
  goalFormDefaults,
  goalFormSchema,
  toGoalFields,
  type GoalFormData,
  type GoalFormValues,
} from '../schemas';
import type { Goal } from '../types';

const formErrors: ErrorMessageOverrides = {
  issues: { insufficient_goal_balance: t('goals.errors.initialTooLow') },
};

/** Campos dentro de "Mais opções": um erro num deles abre a seção. */
const MORE_FIELDS = ['initial_balance_cents', 'target_date', 'color', 'notes'] as const;

/**
 * Formulário da reserva (FE-093). Nome, alvo e aporte à vista; o resto em "Mais opções", que já abre
 * se a reserva usa algum deles. Sem alvo, a data desejada some. Criar manda `POST`; editar, `PATCH` só com o que mudou.
 */
export function GoalForm({ goal: current, onDone }: { goal: Goal | null; onDone: () => void }) {
  // Como estava ao abrir (FE-152): se mudar em outro aparelho, só vai no salvar o que se mexeu aqui.
  const [goal] = useState(current);
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const { user } = useSession();
  const openCycle = useCycle(useWorkspace().data?.open_cycle_id).data;
  const [moreOpen, setMoreOpen] = useState(
    goal !== null &&
      Boolean(goal.initial_balance_cents || goal.target_date || goal.color || goal.notes),
  );
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por formulário: reenviar depois de uma falha de rede não duplica a reserva.
  const [draftId] = useState(() => crypto.randomUUID());

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<GoalFormValues, unknown, GoalFormData>({
    resolver: zodResolver(goalFormSchema),
    defaultValues: goalFormDefaults(goal),
  });
  const [target, monthly, initial, targetDate] = useWatch({
    control,
    name: ['target_cents', 'monthly_contribution_cents', 'initial_balance_cents', 'target_date'],
  });

  // O que os movimentos já somaram ao saldo inicial continua valendo com um saldo inicial novo.
  const moved = goal ? goal.balance_cents - goal.initial_balance_cents : 0;
  const suggestion =
    target === null
      ? null
      : suggestContribution(
          openCycle?.reference_month ?? todayIn(user?.timezone),
          targetDate,
          target - (initial ?? 0) - moved,
        );
  const canApply =
    goal !== null &&
    changesPlan(goal, {
      target_cents: target,
      monthly_contribution_cents: monthly,
      initial_balance_cents: initial,
    });

  const onSubmit = handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        if (goal) {
          const body = goalChanges(goal, values);
          if (Object.keys(body).length > 0) await update.mutateAsync({ id: goal.id, body });
        } else {
          await create.mutateAsync({ id: draftId, ...toGoalFields(values) });
        }
        toast.success(t(goal ? 'goals.form.saved' : 'goals.form.created', { name: values.name }));
        onDone();
      } catch (error) {
        const applied = applyFieldErrors<keyof GoalFormValues>(
          error,
          (name, message) => {
            setError(name, message);
            if ((MORE_FIELDS as readonly string[]).includes(name)) setMoreOpen(true);
          },
          formErrors,
        );
        if (applied === 0) setFormError(errorMessage(error, formErrors));
      }
    },
    (invalid) => {
      if (MORE_FIELDS.some((name) => invalid[name])) setMoreOpen(true);
    },
  );

  return (
    <form
      noValidate
      aria-label={goal ? t('goals.form.editTitle', { name: goal.name }) : t('goals.form.newTitle')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('goals.form.name')}
          required
          maxLength={80}
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        <Controller
          control={control}
          name="target_cents"
          render={({ field }) => (
            <MoneyInput
              label={t('goals.form.target')}
              description={t('goals.form.targetHint')}
              compactPreview
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              error={errors.target_cents?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="monthly_contribution_cents"
          render={({ field }) => (
            <MoneyInput
              label={t('goals.form.monthly')}
              description={t('goals.form.monthlyHint')}
              compactPreview
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              error={errors.monthly_contribution_cents?.message}
            />
          )}
        />
        {canApply && (
          <Checkbox
            label={t('goals.form.applyToOpen')}
            description={t('goals.form.applyToOpenHint')}
            {...register('apply_to_open_cycles')}
          />
        )}

        <div>
          <Button
            variant="subtle"
            size="compact-sm"
            px={0}
            aria-expanded={moreOpen}
            rightSection={
              moreOpen ? (
                <IconChevronUp size={16} aria-hidden="true" />
              ) : (
                <IconChevronDown size={16} aria-hidden="true" />
              )
            }
            onClick={() => setMoreOpen((open) => !open)}
          >
            {t('goals.form.more')}
          </Button>
          <Collapse expanded={moreOpen}>
            <Stack gap="md" pt="sm">
              {target !== null && (
                <Stack gap={4}>
                  <TextInput
                    type="date"
                    label={t('goals.form.targetDate')}
                    error={errors.target_date?.message}
                    {...register('target_date')}
                  />
                  <div role="status">
                    {suggestion?.kind === 'past' && (
                      <Text size="sm" c="dimmed">
                        {t('goals.form.past')}
                      </Text>
                    )}
                    {suggestion?.kind === 'monthly' && (
                      <Text size="sm">
                        {t('goals.form.suggestion', {
                          month: formatMonth(targetDate),
                          amount: formatMoney(suggestion.cents),
                        })}
                      </Text>
                    )}
                  </div>
                  {suggestion?.kind === 'monthly' && suggestion.cents !== monthly && (
                    <Button
                      variant="light"
                      size="compact-sm"
                      style={{ alignSelf: 'flex-start' }}
                      onClick={() =>
                        setValue('monthly_contribution_cents', suggestion.cents, {
                          shouldDirty: true,
                        })
                      }
                    >
                      {t('goals.form.useSuggestion')}
                    </Button>
                  )}
                </Stack>
              )}
              <Controller
                control={control}
                name="initial_balance_cents"
                render={({ field }) => (
                  <MoneyInput
                    label={t('goals.form.initial')}
                    description={t('goals.form.initialHint')}
                    compactPreview
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    error={errors.initial_balance_cents?.message}
                  />
                )}
              />
              <Controller
                control={control}
                name="color"
                render={({ field }) => (
                  <ColorInput
                    label={t('goals.form.color')}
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
              <Textarea
                label={t('goals.form.notes')}
                autosize
                minRows={2}
                error={errors.notes?.message}
                {...register('notes')}
              />
            </Stack>
          </Collapse>
        </div>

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
