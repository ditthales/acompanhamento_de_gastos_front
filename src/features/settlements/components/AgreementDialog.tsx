import { Alert, Button, Center, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { useCycle, useRecentCycles } from '@/features/cycles/api';
import {
  useCyclePeopleBalances,
  type CyclePersonBalance,
} from '@/features/dashboard/hooks/useCyclePeopleBalances';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useAgreement } from '../hooks/useAgreement';
import { agreementEffect, agreementTotal, expectedCents } from '../lib/agreement';
import { MAX_CENTS } from '../schemas';

/** `?dialog=combinar&person=…&cycle=…` abre "Combinar valor" (FE-083). */
export const AGREEMENT_DIALOG = 'combinar';

const PARAMS = ['dialog', 'person', 'cycle'];

export function agreementDialogParams(
  current: URLSearchParams,
  { personId, cycleId }: { personId: string; cycleId: string },
): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set('dialog', AGREEMENT_DIALOG);
  next.set('person', personId);
  next.set('cycle', cycleId);
  return next;
}

/** Montado no `Layout`, como "Registrar acerto". */
export function AgreementDialog() {
  const [params, setParams] = useSearchParams();
  const opened = params.get('dialog') === AGREEMENT_DIALOG;
  const personId = params.get('person');
  const cycleId = params.get('cycle');

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const key of PARAMS) next.delete(key);
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('settlements.agreement.title')}
      centered
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened &&
        (personId && cycleId ? (
          <AgreementLoader personId={personId} cycleId={cycleId} onClose={close} />
        ) : (
          <Text size="sm">{t('settlements.agreement.unavailable')}</Text>
        ))}
    </Modal>
  );
}

interface AgreementTargetProps {
  personId: string;
  cycleId: string;
  onClose: () => void;
}

function AgreementLoader({ personId, cycleId, onClose }: AgreementTargetProps) {
  const balances = useCyclePeopleBalances(cycleId);
  const cycle = useCycle(cycleId);
  const recent = useRecentCycles();
  const error = balances.error ?? cycle.error;

  if (error && !(balances.data && cycle.data))
    return <Text role="alert">{errorMessage(error)}</Text>;
  if (!balances.data || !cycle.data || recent.isPending) {
    return (
      <Center py="lg">
        <Loader aria-label={t('app.loading')} />
      </Center>
    );
  }
  const { label, reference_month, status } = cycle.data;
  const person = balances.data.find((p) => p.person_id === personId);
  if (!person || expectedCents(person) <= 0 || status === 'closed') {
    return <Text size="sm">{t('settlements.agreement.unavailable')}</Text>;
  }
  // Destino do que passa do combinado: o primeiro ciclo não fechado depois deste (BE-114).
  const next = (recent.data ?? [])
    .filter((c) => c.status !== 'closed' && c.reference_month > reference_month)
    .sort((a, b) => a.reference_month.localeCompare(b.reference_month))[0];

  return (
    <AgreementForm
      person={person}
      cycleId={cycleId}
      cycleLabel={label}
      nextLabel={next?.label ?? null}
      onClose={onClose}
    />
  );
}

function AgreementForm({
  person,
  cycleId,
  cycleLabel,
  nextLabel,
  onClose,
}: {
  person: CyclePersonBalance;
  cycleId: string;
  cycleLabel: string;
  /** `null`: ainda não há próximo ciclo. */
  nextLabel: string | null;
  onClose: () => void;
}) {
  const save = useAgreement();
  const [cents, setCents] = useState<number | null>(person.agreed_cents);
  /** "Tudo": salvar remove o combinado, em vez de gravar um valor igual ao saldo. */
  const [all, setAll] = useState(false);
  const { name, received_cents: settled } = person;
  const total = agreementTotal(person);
  const tooBig = cents !== null && cents > MAX_CENTS;

  const choose = (value: number, isAll = false) => {
    setCents(value);
    setAll(isAll);
  };

  let effect: string | null = null;
  let exceeds = false;
  if (all) {
    effect = t('settlements.agreement.effectAll', {
      amount: formatMoney(expectedCents(person)),
      cycle: cycleLabel,
    });
  } else if (cents !== null && !tooBig) {
    const result = agreementEffect(person, cents);
    exceeds = result.exceeds;
    effect =
      result.counted > 0
        ? t('settlements.agreement.counted', {
            amount: formatMoney(result.counted),
            cycle: cycleLabel,
          })
        : t('settlements.agreement.countedNothing', { cycle: cycleLabel });
    if (result.deferred > 0) {
      const amount = formatMoney(result.deferred);
      effect += ` ${
        nextLabel
          ? t('settlements.agreement.deferred', { amount, next: nextLabel })
          : t('settlements.agreement.deferredNoNext', { amount })
      }`;
    }
  }

  const submit = () => {
    if (cents === null || tooBig) return;
    save.mutate(
      { cycleId, personId: person.person_id, amountCents: all ? null : cents },
      {
        onSuccess: () => {
          toast.success(
            all
              ? t('settlements.agreement.removed', { name })
              : t('settlements.agreement.saved', { name, amount: formatMoney(cents) }),
          );
          onClose();
        },
      },
    );
  };

  return (
    <form
      noValidate
      aria-label={t('settlements.agreement.title')}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Stack gap="md">
        <Text size="sm">
          {t('settlements.agreement.balance', {
            name,
            amount: formatMoney(expectedCents(person)),
            cycle: cycleLabel,
          })}
        </Text>
        <Stack gap="xs">
          <MoneyInput
            label={t('settlements.agreement.amount', { name })}
            description={
              settled > 0
                ? t('settlements.agreement.amountHint', { settled: formatMoney(settled) })
                : undefined
            }
            required
            data-autofocus
            value={cents}
            onChange={(value) => {
              setCents(value);
              setAll(false);
            }}
            error={tooBig ? t('validation.amountTooBig') : undefined}
          />
          <Group gap="xs">
            <Button size="compact-sm" variant="light" onClick={() => choose(Math.round(total / 2))}>
              {t('settlements.agreement.half')}
            </Button>
            <Button size="compact-sm" variant="light" onClick={() => choose(0)}>
              {t('settlements.agreement.nothing')}
            </Button>
            <Button size="compact-sm" variant="light" onClick={() => choose(total, true)}>
              {t('settlements.agreement.all')}
            </Button>
          </Group>
        </Stack>
        <div role="status">
          {exceeds && (
            <Text size="sm" c="orange.9">
              {t('settlements.agreement.exceeds')}
            </Text>
          )}
          {effect && (
            <Text size="sm" fw={500}>
              {effect}
            </Text>
          )}
        </div>
        {save.isError && (
          <Alert color="red" role="alert">
            {errorMessage(save.error)}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={save.isPending}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending} disabled={cents === null || tooBig}>
            {t('settlements.agreement.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
