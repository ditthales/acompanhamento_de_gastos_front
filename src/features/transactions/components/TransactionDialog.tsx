import { Modal, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { NEW_CYCLE_DIALOG } from '@/features/cycles/components/NewCycleDialog';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import { planDialogParams } from '@/features/installments/components/InstallmentPlanDialog';
import { errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useTransaction } from '../hooks/useTransaction';
import { TransactionForm } from './TransactionForm';

/** `?dialog=lancamento` abre o lançamento rápido de qualquer tela (FE-051). */
export const NEW_TRANSACTION_DIALOG = 'lancamento';

/** `?dialog=editar&id=…` abre a edição de um lançamento (FE-053). */
export const EDIT_TRANSACTION_DIALOG = 'editar';

/**
 * Diálogo do lançamento rápido, montado no `Layout` e aberto pelo "+ Lançamento" do cabeçalho
 * no ciclo selecionado. "Criar ciclo" troca para o diálogo de novo ciclo com o mês preenchido.
 */
export function TransactionDialog() {
  const [params, setParams] = useSearchParams();
  const dialog = params.get('dialog');
  const editId = dialog === EDIT_TRANSACTION_DIALOG ? params.get('id') : null;
  const opened = dialog === NEW_TRANSACTION_DIALOG || editId !== null;
  const detail = useTransaction(editId);
  const { cycleId } = useSelectedCycle();
  // No celular, o formulário ocupa a tela toda.
  const small = useMediaQuery('(max-width: 40em)');

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        next.delete('id');
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t(editId ? 'transactions.edit.title' : 'transactions.form.title')}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {editId && detail.isError && (
        <Text role="alert">
          {isApiError(detail.error) && detail.error.status === 404
            ? t('transactions.edit.notFound')
            : errorMessage(detail.error)}
        </Text>
      )}
      {editId && !detail.data && !detail.isError && (
        <Stack gap="sm" role="status" aria-label={t('transactions.edit.loading')}>
          <Skeleton height={36} />
          <Skeleton height={36} />
          <Skeleton height={36} />
        </Stack>
      )}
      {editId && detail.data && (
        <TransactionForm
          key={detail.data.id}
          transaction={detail.data}
          defaultCycleId={detail.data.cycle_id}
          onClose={close}
          onCreateCycle={() => undefined}
        />
      )}
      {dialog === NEW_TRANSACTION_DIALOG && (
        <TransactionForm
          defaultCycleId={cycleId}
          onClose={close}
          onCreateCycle={(referenceMonth) =>
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.set('dialog', NEW_CYCLE_DIALOG);
              next.set('mes', referenceMonth.slice(0, 7));
              return next;
            })
          }
          onInstallments={(prefill) =>
            setParams((current) => planDialogParams(current, prefill), { replace: true })
          }
        />
      )}
    </Modal>
  );
}
