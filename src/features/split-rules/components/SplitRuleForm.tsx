import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Input,
  SegmentedControl,
  Skeleton,
  Stack,
  TextInput,
} from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { toast } from '@/components/Toast';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import {
  useCreateSplitRule,
  useSplitPreview,
  useSplitRule,
  useUpdateSplitRule,
} from '../hooks/useSplitRules';
import {
  divisionChanged,
  splitRuleChanges,
  splitRuleFormDefaults,
  splitRuleFormSchema,
  SPLIT_METHODS,
  toParticipantsIn,
  type SplitRuleFormValues,
} from '../schemas';
import type { SplitRule } from '../types';
import { ParticipantsField } from './ParticipantsField';
import {
  canPreview,
  localShares,
  PREVIEW_AMOUNT_CENTS,
  SplitPreview,
  type PreviewShare,
} from './SplitPreview';

/** Mensagens dos erros desta tela (BE-041 a BE-044). */
export const splitRuleErrors: ErrorMessageOverrides = {
  issues: {
    self_required: t('splitRules.errors.self_required'),
    percent_sum: t('splitRules.errors.percent_sum'),
    percent_missing: t('splitRules.errors.percent_missing'),
    income_missing: t('splitRules.errors.income_missing'),
    income_zero: t('splitRules.errors.income_zero'),
    min_participants: t('splitRules.errors.min_participants'),
    person_archived: t('splitRules.errors.person_archived'),
    rule_in_use: t('splitRules.errors.rule_in_use'),
  },
};

/** "3 parcelamentos e 1 recorrente", ou `null` sem uso. */
export function usageText(usage: { installment_plans: number; recurring_templates: number }) {
  const parts: string[] = [];
  const { installment_plans: plans, recurring_templates: recurring } = usage;
  if (plans > 0) {
    parts.push(
      plans === 1 ? t('splitRules.usage.plansOne') : t('splitRules.usage.plans', { count: plans }),
    );
  }
  if (recurring > 0) {
    parts.push(
      recurring === 1
        ? t('splitRules.usage.recurringOne')
        : t('splitRules.usage.recurring', { count: recurring }),
    );
  }
  return parts.length ? parts.join(t('splitRules.usage.and')) : null;
}

export interface SplitRuleFormProps {
  /** Regra a editar; sem ela, cria uma nova. */
  rule?: SplitRule | null;
  /** Nome e método sugeridos de uma regra nova (FE-014). */
  initial?: Partial<Pick<SplitRuleFormValues, 'name' | 'method'>>;
  /** Primeiro acesso (FE-014): já com a primeira pessoa além de "eu", e a prévia mostra a %. */
  compact?: boolean;
  onDone: () => void;
}

/**
 * Formulário da regra (FE-023): nome, método, participantes e a pré-visualização ao vivo. Na
 * edição, se a divisão mudar, mostra o uso da regra (BE-042) e sempre a caixa de reaplicar nos
 * ciclos abertos (BE-043), porque o `usage` não conta lançamentos avulsos.
 */
export function SplitRuleForm({ rule, initial, compact = false, onDone }: SplitRuleFormProps) {
  const people = usePeople();
  if (!rule && !people.data) {
    return (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={36} />
        <Skeleton height={36} />
        <Skeleton height={80} />
      </Stack>
    );
  }
  const self = people.data?.find((p) => p.is_self) ?? null;
  const other = compact ? people.data?.find((p) => !p.is_self) : undefined;
  const defaults = {
    ...splitRuleFormDefaults(rule, self, other ? [other] : []),
    ...(rule ? {} : initial),
  };
  return (
    <RuleFormInner rule={rule ?? null} defaults={defaults} compact={compact} onDone={onDone} />
  );
}

function RuleFormInner({
  rule,
  defaults,
  compact,
  onDone,
}: {
  rule: SplitRule | null;
  defaults: SplitRuleFormValues;
  compact: boolean;
  onDone: () => void;
}) {
  const create = useCreateSplitRule();
  const update = useUpdateSplitRule();
  const detail = useSplitRule(rule?.id ?? null);
  const [formError, setFormError] = useState<string | null>(null);
  const [reapply, setReapply] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setError,
    trigger,
    formState: { errors, isSubmitted },
  } = useForm<SplitRuleFormValues>({
    resolver: zodResolver(splitRuleFormSchema),
    defaultValues: defaults,
  });

  const method = useWatch({ control, name: 'method' });
  const participants = useWatch({ control, name: 'participants' });
  const current: SplitRuleFormValues = { name: '', method, participants };
  const changed = rule ? divisionChanged(rule, current) : true;

  const server = useSplitPreview(rule?.id ?? null, PREVIEW_AMOUNT_CENTS, rule !== null && !changed);
  let shares: PreviewShare[] | null = null;
  let source: 'local' | 'server' = 'local';
  if (rule && !changed && server.data) {
    shares = server.data.shares;
    source = 'server';
  } else if (canPreview(method, participants)) {
    shares = localShares(method, participants, PREVIEW_AMOUNT_CENTS);
  }

  const usage = detail.data ? usageText(detail.data.usage) : null;

  /** No primeiro acesso a lista logo acima já mostra o que foi salvo: sem aviso. */
  const notify = (message: string) => {
    if (!compact) toast.success(message);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (rule) {
        const body = splitRuleChanges(rule, values, reapply);
        let reapplied: number | undefined;
        if (Object.keys(body).length > 0) {
          const result = await update.mutateAsync({ id: rule.id, body });
          reapplied = result.reapplied_transactions;
        }
        notify(t('splitRules.saved', { name: values.name.trim() }));
        if (reapplied !== undefined) {
          notify(
            reapplied === 1
              ? t('splitRules.reappliedOne')
              : t('splitRules.reapplied', { count: reapplied }),
          );
        }
      } else {
        await create.mutateAsync({
          name: values.name.trim(),
          method: values.method,
          participants: toParticipantsIn(values.method, values.participants),
        });
        notify(t('splitRules.created', { name: values.name.trim() }));
      }
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<
        'name' | 'participants' | `participants.${number}.${'percent' | 'income_cents'}`
      >(error, setError, splitRuleErrors);
      if (applied === 0) setFormError(errorMessage(error, splitRuleErrors));
    }
  });

  const title = rule ? t('splitRules.editTitle', { name: rule.name }) : t('splitRules.newTitle');

  return (
    <form noValidate aria-label={title} onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('splitRules.fields.name')}
          description={t('splitRules.fields.nameHint')}
          required
          maxLength={60}
          data-autofocus
          autoComplete="off"
          error={errors.name?.message}
          {...register('name')}
        />

        <Controller
          control={control}
          name="method"
          render={({ field }) => (
            <Input.Wrapper
              label={t('splitRules.fields.method')}
              labelElement="div"
              description={t(`splitRules.methodHints.${field.value}`)}
              inputWrapperOrder={['label', 'input', 'description', 'error']}
            >
              <SegmentedControl
                fullWidth
                name={field.name}
                value={field.value}
                onChange={(value) => {
                  field.onChange(value);
                  // "Eu" obrigatório e o mínimo de 2 dependem do método: revalida a lista.
                  if (isSubmitted) void trigger('participants');
                }}
                data={SPLIT_METHODS.map((m) => ({ value: m, label: t(`splitRules.methods.${m}`) }))}
                mb={4}
              />
            </Input.Wrapper>
          )}
        />

        <ParticipantsField control={control} errors={errors} />

        <SplitPreview shares={shares} source={source} showPercent={compact} />

        {rule && changed && (
          <Stack gap="xs">
            {usage && (
              <Alert
                color="yellow"
                variant="light"
                icon={<IconInfoCircle size={18} aria-hidden="true" />}
              >
                {t('splitRules.edit.usage', { usage })}
              </Alert>
            )}
            <Checkbox
              label={t('splitRules.edit.reapply')}
              description={t('splitRules.edit.reapplyHint')}
              checked={reapply}
              onChange={(event) => setReapply(event.currentTarget.checked)}
            />
          </Stack>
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
