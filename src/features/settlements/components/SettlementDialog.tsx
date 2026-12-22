import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import { t } from '@/i18n/pt-BR';
import { MAX_CENTS, type SettlementDirection } from '../schemas';
import { SettlementForm } from './SettlementForm';

/** `?dialog=acerto&person=…&cycle=…&direction=…&amount=…` abre "Registrar acerto" de qualquer tela (FE-071). */
export const SETTLEMENT_DIALOG = 'acerto';

const PARAMS = ['dialog', 'person', 'cycle', 'direction', 'amount'];

export interface SettlementDialogTarget {
  personId: string;
  cycleId?: string;
  /** Sem ele, o sinal do saldo escolhe. */
  direction?: SettlementDirection;
  /** Valor já preenchido, em centavos e sem sinal. */
  amountCents?: number;
}

/** Os parâmetros que abrem o diálogo, com a pessoa e (se houver) ciclo, sentido e valor. */
export function settlementDialogParams(
  current: URLSearchParams,
  { personId, cycleId, direction, amountCents }: SettlementDialogTarget,
): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of PARAMS) next.delete(key);
  next.set('dialog', SETTLEMENT_DIALOG);
  next.set('person', personId);
  if (cycleId) next.set('cycle', cycleId);
  if (direction) next.set('direction', direction);
  if (amountCents) next.set('amount', String(amountCents));
  return next;
}

/** O que vem da URL pode ter sido editado à mão: fora do esperado, vale como ausente. */
function parseDirection(value: string | null): SettlementDirection | null {
  return value === 'paid' || value === 'received' ? value : null;
}
function parseAmount(value: string | null): number | null {
  const cents = value && /^\d+$/.test(value) ? Number(value) : 0;
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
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
        for (const key of PARAMS) next.delete(key);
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
          defaultDirection={parseDirection(params.get('direction'))}
          defaultAmountCents={parseAmount(params.get('amount'))}
          onClose={close}
        />
      )}
    </Modal>
  );
}
