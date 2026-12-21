import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { useSession } from '@/features/auth/session';
import { useCycle } from '@/features/cycles/api';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import type { PlanFormDefaults } from '../schemas';
import { InstallmentPlanForm } from './InstallmentPlanForm';

/** `?dialog=parcelado` abre a compra parcelada de qualquer tela (FE-061). */
export const NEW_PLAN_DIALOG = 'parcelado';

/** Parâmetros que levam o que já foi digitado no lançamento ("É parcelado?", FE-051). */
export const PLAN_PREFILL_PARAMS = {
  description: 'descricao',
  account: 'conta',
  category: 'categoria',
  amount: 'valor',
} as const;

/** Valores do lançamento → parâmetros da URL do diálogo. */
export function planDialogParams(current: URLSearchParams, prefill: PlanFormDefaults) {
  const next = new URLSearchParams(current);
  next.set('dialog', NEW_PLAN_DIALOG);
  const set = (key: string, value: string | number | null | undefined) => {
    if (value === null || value === undefined || value === '') next.delete(key);
    else next.set(key, String(value));
  };
  set(PLAN_PREFILL_PARAMS.description, prefill.description);
  set(PLAN_PREFILL_PARAMS.account, prefill.account_id);
  set(PLAN_PREFILL_PARAMS.category, prefill.category_id);
  set(PLAN_PREFILL_PARAMS.amount, prefill.amount_cents);
  return next;
}

function prefillFrom(params: URLSearchParams): PlanFormDefaults {
  const amount = Number(params.get(PLAN_PREFILL_PARAMS.amount));
  return {
    description: params.get(PLAN_PREFILL_PARAMS.description) ?? undefined,
    account_id: params.get(PLAN_PREFILL_PARAMS.account),
    category_id: params.get(PLAN_PREFILL_PARAMS.category),
    amount_cents: Number.isInteger(amount) && amount > 0 ? amount : null,
  };
}

/**
 * Diálogo "Nova compra parcelada" (FE-061), montado no `Layout`. "Começa agora" usa o mês do ciclo
 * atual; sem ciclo atual, o mês de hoje (com aviso).
 */
export function InstallmentPlanDialog() {
  const [params, setParams] = useSearchParams();
  const opened = params.get('dialog') === NEW_PLAN_DIALOG;
  const { user } = useSession();
  const workspace = useWorkspace().data;
  const openCycle = useCycle(opened ? workspace?.open_cycle_id : null).data;
  const small = useMediaQuery('(max-width: 40em)');
  const today = todayIn(user?.timezone);
  const currentMonth = openCycle?.reference_month ?? `${today.slice(0, 7)}-01`;
  // Espera o ciclo atual para o "Começa agora" não nascer com o mês errado.
  const ready = workspace !== undefined && (!workspace.open_cycle_id || openCycle !== undefined);

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        for (const key of Object.values(PLAN_PREFILL_PARAMS)) next.delete(key);
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t('installments.form.title')}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened && ready && (
        <InstallmentPlanForm
          prefill={prefillFrom(params)}
          currentMonth={currentMonth}
          hasOpenCycle={Boolean(openCycle)}
          onDone={close}
        />
      )}
    </Modal>
  );
}
