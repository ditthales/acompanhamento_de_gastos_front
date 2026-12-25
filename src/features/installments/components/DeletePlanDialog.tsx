import { Alert, Anchor, Skeleton, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useRecentCycles } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { useDeletePlan } from '../hooks/useDeletePlan';
import { useInstallmentPlan } from '../hooks/useInstallmentPlan';
import { planErrors } from './InstallmentPlanForm';

export interface DeletePlanDialogProps {
  planId: string;
  /** O nome já conhecido por quem abre, para o título não esperar o detalhe. */
  name: string;
  onClose: () => void;
  onDeleted?: () => void;
}

const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

/** Os ciclos fechados da recusa `installments_in_closed_cycles` (BE-178). */
function closedCyclesOf(error: unknown): string[] | null {
  if (!isApiError(error)) return null;
  const detail = error.details.find((d) => d.issue === 'installments_in_closed_cycles') as
    { cycles?: { label: string }[] } | undefined;
  return detail ? (detail.cycles ?? []).map((c) => c.label) : null;
}

/**
 * Excluir (FE-138, D-026 do backend): o parcelamento some das Prestações e dos ciclos. Serve à página
 * da prestação e ao checklist, por isso busca o detalhe pelo id. Montar só quando for abrir. Com
 * parcela em ciclo fechado, diz quais ciclos são e não deixa confirmar; a API tem a palavra final.
 */
export function DeletePlanDialog({ planId, name, onClose, onDeleted }: DeletePlanDialogProps) {
  const { data: plan, error: loadError } = useInstallmentPlan(planId);
  const cycles = useRecentCycles().data;
  const remove = useDeletePlan(planId);
  const [error, setError] = useState<unknown>(null);

  const generated = plan?.installments.filter((i) => i.state === 'generated') ?? [];
  const settled = generated.filter((i) => i.is_settled).length;
  const refused = closedCyclesOf(error);
  const closed =
    refused ??
    (cycles ?? [])
      .filter((c) => c.status === 'closed' && generated.some((i) => i.cycle_id === c.id))
      .sort((a, b) => a.reference_month.localeCompare(b.reference_month))
      .map((c) => c.label);
  const blocked = refused !== null || closed.length > 0;

  const confirm = async () => {
    setError(null);
    try {
      await remove.mutateAsync();
      toast.success(t('installments.delete.done', { name }));
      onClose();
      onDeleted?.();
    } catch (err) {
      setError(err);
    }
  };

  let message;
  if (loadError && !plan) {
    message = (
      <Text size="sm" role="alert">
        {t('installments.detail.loadError')} {errorMessage(loadError)}
      </Text>
    );
  } else if (!plan) {
    message = (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={14} />
        <Skeleton height={14} width="70%" />
      </Stack>
    );
  } else if (blocked) {
    message = (
      <Stack gap="sm" role={refused ? 'alert' : undefined}>
        <Text size="sm">
          {t('installments.delete.closed', { name, cycles: list.format(closed) })}
        </Text>
        <Text size="sm">
          {t('installments.delete.reopen')}{' '}
          <Anchor component={Link} to="/ciclos" inherit>
            {t('installments.delete.seeCycles')}
          </Anchor>
        </Text>
        {plan.status.state !== 'cancelled' && (
          <Text size="sm">{t('installments.delete.orCancel')}</Text>
        )}
      </Stack>
    );
  } else {
    const n = generated.length;
    message = (
      <Stack gap="sm">
        {error !== null && (
          <Alert color="red" role="alert">
            {errorMessage(error, planErrors)}
          </Alert>
        )}
        <Text size="sm">
          {n === 0
            ? t('installments.delete.bodyEmpty')
            : t(`installments.delete.body.${n === 1 ? 'one' : 'other'}`, { n })}
          {settled > 0 &&
            ` ${t(`installments.delete.settled.${n === 1 ? 'only' : settled === 1 ? 'one' : 'other'}`, { n: settled })}`}
        </Text>
        {plan.counterparty_person_name && (
          <Text size="sm">
            {t('installments.delete.settlements', { person: plan.counterparty_person_name })}
          </Text>
        )}
        <Text size="sm">{t('installments.delete.noUndo')}</Text>
      </Stack>
    );
  }

  return (
    <ConfirmDialog
      opened
      title={t('installments.delete.title', { name })}
      message={message}
      cancelLabel={t('installments.cancel.keep')}
      confirmLabel={t('installments.delete.confirm')}
      confirmDisabled={!plan || blocked}
      loading={remove.isPending}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
