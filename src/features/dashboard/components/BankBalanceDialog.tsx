import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useChangeBankBalance, type BankBalanceChange } from '../hooks/useBankBalance';

/** `take`: tirar. `add`: somar. `set`: dizer quanto há agora. */
export type BankBalanceMode = 'take' | 'add' | 'set';

export interface BankBalanceDialogProps {
  cycleId: string;
  mode: BankBalanceMode | null;
  /** O saldo de agora; `null` se ainda não foi informado. */
  balance: number | null;
  onClose: () => void;
  onSaved: (change: BankBalanceChange) => void;
}

/** Tirar, somar ou corrigir o saldo no banco (FE-161): um campo só, e como o saldo fica. */
export function BankBalanceDialog({ mode, ...props }: BankBalanceDialogProps) {
  return (
    <Modal
      opened={mode !== null}
      onClose={props.onClose}
      title={mode && t(`dashboard.bank.dialog.${mode}.title`)}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      {mode && <Form mode={mode} {...props} />}
    </Modal>
  );
}

function Form({
  cycleId,
  mode,
  balance,
  onClose,
  onSaved,
}: BankBalanceDialogProps & { mode: BankBalanceMode }) {
  const change = useChangeBankBalance(cycleId);
  const [cents, setCents] = useState<number | null>(mode === 'set' ? balance : null);
  const [submitted, setSubmitted] = useState(false);
  const valid = cents !== null && (mode === 'set' || cents > 0);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!valid || change.isPending) return;
    const body: BankBalanceChange =
      mode === 'set'
        ? { kind: 'set', cents }
        : { kind: 'adjust', cents: mode === 'take' ? -cents : cents };
    change.mutate(body, {
      onSuccess: () => {
        onSaved(body);
        onClose();
      },
    });
  };

  return (
    <form noValidate onSubmit={onSubmit}>
      <Stack gap="md">
        <Text size="sm">{t(`dashboard.bank.dialog.${mode}.body`)}</Text>
        {change.isError && (
          <Alert color="red" role="alert">
            {errorMessage(change.error)}
          </Alert>
        )}
        <MoneyInput
          label={t(`dashboard.bank.dialog.${mode}.field`)}
          value={cents}
          onChange={setCents}
          allowNegative={mode === 'set'}
          error={submitted && !valid ? t('dashboard.bank.dialog.invalid') : undefined}
          data-autofocus
          required
        />
        {mode !== 'set' && (
          <Text size="sm" role="status" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {t(valid ? 'dashboard.bank.dialog.result' : 'dashboard.bank.dialog.current', {
              value: formatMoney((balance ?? 0) + (valid ? (mode === 'take' ? -cents : cents) : 0)),
            })}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={change.isPending}>
            {t(`dashboard.bank.dialog.${mode}.confirm`)}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
