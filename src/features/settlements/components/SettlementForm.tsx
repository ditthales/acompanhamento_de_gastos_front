import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  applyFieldErrors,
  errorMessage,
  isApiError,
  type ErrorMessageOverrides,
} from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PersonPicker } from '@/components/PersonPicker';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { useRecentCycles, useReopenCycle } from '@/features/cycles/api';
import { absMoney, balanceDirection } from '@/features/people/balance';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { usePersonBalances } from '@/features/people/hooks/usePersonBalances';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { useCreateSettlement } from '../hooks/useCreateSettlement';
import { settlementCycles, type SettlementCycle } from '../lib/cycle-options';
import {
  settlementFormSchema,
  signedAmount,
  toCreateSettlementBody,
  type SettlementDirection,
  type SettlementFormValues,
} from '../schemas';

const settlementErrors: ErrorMessageOverrides = {
  issues: { nothing_to_settle: t('settlements.errors.nothing_to_settle') },
};

export interface SettlementFormProps {
  defaultPersonId: string | null;
  defaultCycleId: string | null;
  /** Sentido e valor de quem abriu (FE-080); nulos, valem o sinal do saldo e o campo vazio. */
  defaultDirection: SettlementDirection | null;
  defaultAmountCents: number | null;
  onClose: () => void;
}

/**
 * "dez-26-jan-27 (te deve R$ 96,00)", com o aviso de reabrir nos fechados. Sem os saldos (nenhuma
 * pessoa, ou erro ao carregar), só o nome do ciclo.
 */
function cycleLabel(cycle: SettlementCycle, withBalance: boolean): string {
  if (!withBalance) return cycle.label;
  const direction = balanceDirection(cycle.balance_cents);
  const vars = { label: cycle.label, amount: absMoney(cycle.balance_cents) };
  const label = t(`settlements.form.cycleOption.${direction}`, vars);
  return cycle.closed ? t('settlements.form.cycleOption.closed', { label }) : label;
}

/**
 * Registrar acerto (FE-071): a pessoa pagou o que devia, ou eu paguei a ela. O sinal do saldo no
 * ciclo escolhe a direção até o usuário trocar. "Recebi tudo" (ou "Paguei tudo") manda
 * `settle_balance`, e o servidor usa o saldo do momento.
 */
export function SettlementForm({
  defaultPersonId,
  defaultCycleId,
  defaultDirection,
  defaultAmountCents,
  onClose,
}: SettlementFormProps) {
  const { user } = useSession();
  const people = usePeopleList().data;
  const recent = useRecentCycles().data;
  const create = useCreateSettlement();
  const reopen = useReopenCycle();
  const [chosenDirection, setChosenDirection] = useState<SettlementDirection | null>(
    defaultDirection,
  );
  const [closedCycle, setClosedCycle] = useState<{ id: string; label: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por diálogo: reenviar depois de uma falha de rede não duplica o acerto.
  const [draftId] = useState(() => crypto.randomUUID());

  const form = useForm<SettlementFormValues>({
    resolver: zodResolver(settlementFormSchema),
    defaultValues: {
      person_id: defaultPersonId ?? '',
      cycle_id: defaultCycleId ?? '',
      amount_cents: defaultAmountCents,
      settled_on: todayIn(user?.timezone),
      account_id: null,
      notes: '',
    },
  });
  const { control, register, setValue, getValues, setError, clearErrors, formState } = form;
  const errors = formState.errors;
  // Aberto direto pela URL, o ciclo selecionado só é conhecido depois de carregar a lista.
  useEffect(() => {
    if (defaultCycleId && !getValues('cycle_id')) setValue('cycle_id', defaultCycleId);
  }, [defaultCycleId, getValues, setValue]);
  const [personId, cycleId, amount] = useWatch({
    control,
    name: ['person_id', 'cycle_id', 'amount_cents'],
  });

  const person = people?.find((p) => p.id === personId);
  const archived = person !== undefined && person.archived_at !== null;
  const name = person?.name ?? t('settlements.form.thePerson');

  const balances = usePersonBalances(personId || undefined);
  // Até os saldos chegarem não há opções: "em dia" seria mentira, e a direção depende do sinal.
  const cycles = balances.isLoading
    ? []
    : settlementCycles(balances.data?.cycles ?? [], recent ?? []);
  const cycle = cycles.find((c) => c.id === cycleId && !c.closed);
  const balance = cycle?.balance_cents ?? 0;
  const direction = chosenDirection ?? (balance < 0 ? 'paid' : 'received');
  const after = balance - signedAmount(amount ?? 0, direction);

  /** O que sobra quando o valor passa do saldo: permitido, mas avisado. */
  let excess: string | null = null;
  if (cycle && balances.data && amount) {
    if (direction === 'received' && after < 0) {
      excess = t('settlements.form.credit', { amount: absMoney(after), name });
    } else if (direction === 'paid' && after > 0) {
      excess = t('settlements.form.willOwe', { amount: absMoney(after), name });
    }
  }

  const handleError = (error: unknown) => {
    if (isApiError(error) && error.code === 'CYCLE_CLOSED') {
      setClosedCycle({ id: cycleId, label: cycle?.label ?? '' });
      return;
    }
    // O atalho não tem campo próprio: "não há valor em aberto" fica no aviso do formulário.
    const byField = isApiError(error) && error.details[0]?.issue !== 'nothing_to_settle';
    if (byField && applyFieldErrors(error, setError, settlementErrors) > 0) return;
    setFormError(errorMessage(error, settlementErrors));
  };

  const send = async (values: SettlementFormValues, all: boolean) => {
    setFormError(null);
    setClosedCycle(null);
    if (!cycle) {
      setError('cycle_id', { type: 'custom', message: t('settlements.form.cycleRequired') });
      return;
    }
    try {
      const { settlement } = await create.mutateAsync(
        toCreateSettlementBody(values, all ? null : direction, draftId),
      );
      toast.success(
        t(settlement.amount_cents < 0 ? 'settlements.form.savedPaid' : 'settlements.form.saved', {
          amount: absMoney(settlement.amount_cents),
          name,
        }),
      );
      onClose();
    } catch (error) {
      handleError(error);
    }
  };

  const onSubmit = form.handleSubmit((values) => send(values, false));

  /** "Recebi tudo": confere os outros campos, menos o valor, que é o saldo. */
  const onSettleAll = async () => {
    clearErrors();
    const valid = await form.trigger(['person_id', 'cycle_id', 'settled_on', 'notes']);
    if (valid) await send(form.getValues(), true);
  };

  /**
   * Outra pessoa ou outro ciclo: a direção volta a seguir o saldo, e o valor que veio preenchido
   * (era do saldo anterior) sai. O que o usuário digitou fica.
   */
  const followBalance = () => {
    setChosenDirection(null);
    if (defaultAmountCents !== null && getValues('amount_cents') === defaultAmountCents) {
      setValue('amount_cents', null);
    }
    setFormError(null);
    setClosedCycle(null);
  };

  return (
    <form
      noValidate
      aria-label={t('settlements.form.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="sm">
        {archived && (
          <Alert color="orange" role="alert">
            {t('settlements.form.archived', { name })}
          </Alert>
        )}
        <Controller
          control={control}
          name="person_id"
          render={({ field }) => (
            <PersonPicker
              excludeSelf
              required
              value={field.value || null}
              onChange={(id) => {
                field.onChange(id ?? '');
                followBalance();
              }}
              onBlur={field.onBlur}
              error={errors.person_id?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="cycle_id"
          render={({ field }) => (
            <Select
              label={t('settlements.form.cycle')}
              placeholder={t('settlements.form.cyclePlaceholder')}
              required
              allowDeselect={false}
              rightSection={balances.isLoading ? <Loader size={14} /> : undefined}
              data={cycles.map((c) => ({
                value: c.id,
                label: cycleLabel(c, balances.data !== undefined),
                disabled: c.closed,
              }))}
              value={cycle?.id ?? null}
              onChange={(id) => {
                field.onChange(id ?? '');
                clearErrors('cycle_id');
                followBalance();
              }}
              onBlur={field.onBlur}
              error={
                errors.cycle_id?.message ??
                (balances.isLoadingError ? t('settlements.form.balancesError') : undefined)
              }
            />
          )}
        />
        <SegmentedControl
          fullWidth
          aria-label={t('settlements.form.direction')}
          value={direction}
          onChange={(value) => setChosenDirection(value === 'paid' ? 'paid' : 'received')}
          data={[
            { value: 'received', label: t('settlements.form.received', { name }) },
            { value: 'paid', label: t('settlements.form.paid', { name }) },
          ]}
        />
        <Stack gap={2}>
          <Controller
            control={control}
            name="amount_cents"
            render={({ field }) => (
              <MoneyInput
                label={t('settlements.form.amount')}
                required
                data-autofocus={defaultPersonId ? true : undefined}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.amount_cents?.message}
              />
            )}
          />
          {balance !== 0 && (
            <Button
              variant="subtle"
              px={0}
              size="compact-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                setChosenDirection(null);
                setValue('amount_cents', Math.abs(balance), { shouldValidate: true });
              }}
            >
              {t('settlements.form.fullAmount', { amount: absMoney(balance) })}
            </Button>
          )}
          <Text size="sm" c="orange.9" role="status">
            {excess}
          </Text>
        </Stack>
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <TextInput
            type="date"
            label={t('settlements.form.date')}
            required
            error={errors.settled_on?.message}
            {...register('settled_on')}
          />
          <Controller
            control={control}
            name="account_id"
            render={({ field }) => (
              <AccountPicker
                label={t(
                  direction === 'paid' ? 'settlements.form.accountOut' : 'settlements.form.account',
                )}
                clearable
                value={field.value}
                onChange={(id) => field.onChange(id)}
                onBlur={field.onBlur}
                error={errors.account_id?.message}
              />
            )}
          />
        </SimpleGrid>
        <Textarea
          label={t('settlements.form.notes')}
          autosize
          minRows={2}
          error={errors.notes?.message}
          {...register('notes')}
        />

        {closedCycle && (
          <Alert color="orange" role="alert">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{t('settlements.errors.CYCLE_CLOSED')}</Text>
              <Button
                size="compact-sm"
                variant="light"
                color="orange"
                loading={reopen.isPending}
                onClick={() =>
                  reopen.mutate(closedCycle.id, {
                    onSuccess: () => {
                      toast.success(t('cycles.reopen.done', { label: closedCycle.label }));
                      setClosedCycle(null);
                    },
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                {t('settlements.form.reopen', { label: closedCycle.label })}
              </Button>
            </Stack>
          </Alert>
        )}
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}

        <Group justify="flex-end" gap="sm" mt="xs">
          {balance !== 0 && (
            <Button
              variant="default"
              disabled={create.isPending}
              onClick={() => void onSettleAll()}
            >
              {t(balance < 0 ? 'settlements.form.paidAll' : 'settlements.form.receivedAll')}
            </Button>
          )}
          <Button type="submit" loading={create.isPending} disabled={balances.isLoading}>
            {t('settlements.form.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
