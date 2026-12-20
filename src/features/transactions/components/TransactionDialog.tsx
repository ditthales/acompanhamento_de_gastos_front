import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { NEW_CYCLE_DIALOG } from '@/features/cycles/components/NewCycleDialog';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import { t } from '@/i18n/pt-BR';
import { TransactionForm } from './TransactionForm';

/** `?dialog=lancamento` abre o lançamento rápido de qualquer tela (FE-051). */
export const NEW_TRANSACTION_DIALOG = 'lancamento';

/**
 * Diálogo do lançamento rápido, montado no `Layout` e aberto pelo "+ Lançamento" do cabeçalho
 * no ciclo selecionado. "Criar ciclo" troca para o diálogo de novo ciclo com o mês preenchido.
 */
export function TransactionDialog() {
  const [params, setParams] = useSearchParams();
  const opened = params.get('dialog') === NEW_TRANSACTION_DIALOG;
  const { cycleId } = useSelectedCycle();
  // No celular, o formulário ocupa a tela toda.
  const small = useMediaQuery('(max-width: 40em)');

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('transactions.form.title')}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened && (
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
        />
      )}
    </Modal>
  );
}
