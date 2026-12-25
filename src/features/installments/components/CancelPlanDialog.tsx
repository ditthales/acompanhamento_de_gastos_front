import { Alert, Button, Checkbox, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { addMonths, formatMonth } from '@/lib/dates';
import { useCancelPlan } from '../hooks/useCancelPlan';
import type { InstallmentPlanDetail } from '../types';
import { planErrors } from './InstallmentPlanForm';

export interface CancelPlanDialogProps {
  plan: InstallmentPlanDetail;
  opened: boolean;
  onClose: () => void;
  /** "Registrar o valor pago na quitação" marcado: abre o lançamento preenchido (FE-051). */
  onRegisterPayment: (plan: InstallmentPlanDetail) => void;
}

/**
 * Quitar ou cancelar (FE-062, BE-084). "A partir de" começa no mês seguinte ao do ciclo atual
 * (`status.reference_month` do detalhe), então a parcela do mês fica; o mês vai explícito no corpo
 * para não depender de haver ciclo aberto no servidor.
 */
export function CancelPlanDialog({
  plan,
  opened,
  onClose,
  onRegisterPayment,
}: CancelPlanDialogProps) {
  const cancel = useCancelPlan(plan.id);
  const income = plan.type === 'income';
  const currentMonth = plan.status.reference_month;
  const [from, setFrom] = useState(() => addMonths(currentMonth, 1).slice(0, 7));
  const [registerPayment, setRegisterPayment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validFrom = /^\d{4}-\d{2}$/.test(from);

  const close = () => {
    if (cancel.isPending) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!validFrom) return;
    setError(null);
    try {
      const result = await cancel.mutateAsync({ effective_reference_month: `${from}-01` });
      const n = result.deleted;
      toast.success(
        t('installments.cancel.done', {
          name: result.plan.description,
          count: t(`installments.cancel.deleted.${n === 1 ? 'one' : 'other'}`, { n }),
        }),
      );
      onClose();
      if (registerPayment) onRegisterPayment(plan);
    } catch (err) {
      setError(errorMessage(err, planErrors));
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('installments.cancel.title', { name: plan.description })}
      centered
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <Text size="sm">
          {t(income ? 'installments.income.cancel.body' : 'installments.cancel.body')}
        </Text>
        <TextInput
          type="month"
          label={t('installments.cancel.from')}
          description={t('installments.cancel.fromHint', { month: formatMonth(currentMonth) })}
          value={from}
          onChange={(event) => setFrom(event.currentTarget.value)}
          error={validFrom ? undefined : t('installments.validation.month')}
          maw={260}
        />
        <Checkbox
          label={t(
            income
              ? 'installments.income.cancel.registerPayment'
              : 'installments.cancel.registerPayment',
          )}
          description={t(
            income
              ? 'installments.income.cancel.registerPaymentHint'
              : 'installments.cancel.registerPaymentHint',
          )}
          checked={registerPayment}
          onChange={(event) => setRegisterPayment(event.currentTarget.checked)}
        />
        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" onClick={close} data-autofocus>
            {t('installments.cancel.keep')}
          </Button>
          <Button
            color="red"
            loading={cancel.isPending}
            disabled={!validFrom}
            onClick={() => void confirm()}
          >
            {t('installments.cancel.confirm')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
