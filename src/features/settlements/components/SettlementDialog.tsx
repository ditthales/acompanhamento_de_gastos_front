import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import { t } from '@/i18n/pt-BR';
import { SettlementForm } from './SettlementForm';

/** `?dialog=acerto&person=…&cycle=…` abre "Registrar acerto" de qualquer tela (FE-071). */
export const SETTLEMENT_DIALOG = 'acerto';

/** Os parâmetros que abrem o diálogo, com a pessoa e (se houver) o ciclo preenchidos. */
export function settlementDialogParams(
  current: URLSearchParams,
  { personId, cycleId }: { personId: string; cycleId?: string },
): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set('dialog', SETTLEMENT_DIALOG);
  next.set('person', personId);
  if (cycleId) next.set('cycle', cycleId);
  else next.delete('cycle');
  return next;
}

/** Montado no `Layout`, para o checklist, o painel e o extrato abrirem o mesmo diálogo. */
export function SettlementDialog() {
  const [params, setParams] = useSearchParams();
  const opened = params.get('dialog') === SETTLEMENT_DIALOG;
  const { cycleId } = useSelectedCycle();
  const small = useMediaQuery('(max-width: 40em)');

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const key of ['dialog', 'person', 'cycle']) next.delete(key);
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('settlements.form.title')}
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened && (
        <SettlementForm
          defaultPersonId={params.get('person')}
          defaultCycleId={params.get('cycle') ?? cycleId}
          onClose={close}
        />
      )}
    </Modal>
  );
}
