import { Alert, List, Skeleton, Stack, Text } from '@mantine/core';
import { useId } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useCycleDeletionPreview, useDeleteCycle } from '../api';
import type { Cycle, CycleDeletionPreview } from '../types';

const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

/** Uma linha por tipo de coisa que o usuário fez no ciclo. O que está zerado não aparece. */
function lostLines(preview: CycleDeletionPreview): string[] {
  const amounts = [
    preview.manual_expense_cents !== 0 &&
      t('cycles.delete.expenses', { value: formatMoney(preview.manual_expense_cents) }),
    preview.manual_income_cents !== 0 &&
      t('cycles.delete.incomes', { value: formatMoney(preview.manual_income_cents) }),
  ].filter((part) => part !== false);
  const line = (
    key: 'transactions' | 'settled' | 'settlements' | 'goalMovements' | 'adjustments',
    n: number,
  ) => (n === 0 ? null : t(`cycles.delete.${key}.${n === 1 ? 'one' : 'other'}`, { n }));

  const manual = line('transactions', preview.manual_transactions_count);
  return [
    manual && amounts.length > 0 ? `${manual}: ${list.format(amounts)}` : manual,
    line('settled', preview.settled_count),
    line('settlements', preview.settlements_count),
    line('goalMovements', preview.goal_movements_count),
    line('adjustments', preview.adjustments_count),
  ].filter((text) => text !== null);
}

/**
 * Excluir ciclo planejado (FE-139, D-028 do backend). Mostra antes o que o usuário fez nele e não
 * volta; é só um aviso, e confirmar apaga assim mesmo. Montar só quando for abrir.
 */
export function DeleteCycleDialog({
  cycle,
  onClose,
}: {
  cycle: Pick<Cycle, 'id' | 'label'>;
  onClose: () => void;
}) {
  const { data: preview, error: loadError } = useCycleDeletionPreview(cycle.id);
  const remove = useDeleteCycle();
  const titleId = useId();

  const confirm = () =>
    remove.mutate(cycle.id, {
      onSuccess: () => {
        toast.success(t('cycles.delete.done', { label: cycle.label }));
        onClose();
      },
    });

  let message;
  if (loadError) {
    message = (
      <Text size="sm" role="alert">
        {t('cycles.delete.loadError')} {errorMessage(loadError)}
      </Text>
    );
  } else if (!preview) {
    message = (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={14} />
        <Skeleton height={14} width="70%" />
      </Stack>
    );
  } else {
    const lines = lostLines(preview);
    message = (
      <Stack gap="sm">
        {remove.error && (
          <Alert color="red" role="alert">
            {errorMessage(remove.error)}
          </Alert>
        )}
        {lines.length > 0 ? (
          <Stack gap={4}>
            <Text id={titleId} size="sm" fw={600}>
              {t('cycles.delete.lost')}
            </Text>
            <List size="sm" spacing={4} aria-labelledby={titleId}>
              {lines.map((text) => (
                <List.Item key={text}>{text}</List.Item>
              ))}
            </List>
          </Stack>
        ) : (
          <Text size="sm">{t('cycles.delete.nothingLost')}</Text>
        )}
        <Text size="sm">{t('cycles.delete.keeps')}</Text>
        <Text size="sm">{t('cycles.delete.noUndo')}</Text>
      </Stack>
    );
  }

  return (
    <ConfirmDialog
      opened
      title={t('cycles.delete.title', { label: cycle.label })}
      message={message}
      cancelLabel={t('cycles.delete.back')}
      confirmLabel={t('cycles.delete.action')}
      confirmDisabled={!preview || loadError !== null}
      loading={remove.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}
