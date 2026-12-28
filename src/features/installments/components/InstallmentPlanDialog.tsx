import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { useCurrentMonth } from '../hooks/useCurrentMonth';
import type { PlanFormDefaults, PlanType } from '../schemas';
import { InstallmentPlanForm } from './InstallmentPlanForm';

/** `?dialog=parcelado` abre a compra parcelada de qualquer tela (FE-061). */
export const NEW_PLAN_DIALOG = 'parcelado';

/** Parâmetros que levam o que já foi digitado no lançamento ("É parcelado?", FE-051). */
export const PLAN_PREFILL_PARAMS = {
  description: 'descricao',
  /** `conta` é de quem está logado (`AccountBoundary`, FE-174). */
  account: 'onde',
  category: 'categoria',
  amount: 'valor',
  type: 'parcelas',
  person: 'pessoa',
} as const;

/** `?parcelas=receber`: o diálogo abre em "Eu recebo" (FE-135). */
const RECEIVE = 'receber';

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
  set(PLAN_PREFILL_PARAMS.type, prefill.type === 'income' ? RECEIVE : null);
  set(PLAN_PREFILL_PARAMS.person, prefill.counterparty_person_id);
  return next;
}

function prefillFrom(params: URLSearchParams): PlanFormDefaults {
  const amount = Number(params.get(PLAN_PREFILL_PARAMS.amount));
  return {
    type: params.get(PLAN_PREFILL_PARAMS.type) === RECEIVE ? 'income' : 'expense',
    counterparty_person_id: params.get(PLAN_PREFILL_PARAMS.person),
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
  const { currentMonth, cycle: openCycle, ready } = useCurrentMonth(opened);
  const small = useMediaQuery('(max-width: 40em)');
  // O tipo escolhido no formulário; o título acompanha.
  const [chosenType, setChosenType] = useState<PlanType | null>(null);
  const prefill = prefillFrom(params);
  const income = (chosenType ?? prefill.type) === 'income';

  const close = () => {
    setChosenType(null);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        for (const key of Object.values(PLAN_PREFILL_PARAMS)) next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t(income ? 'installments.income.newPlan' : 'installments.form.title')}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened && ready && (
        <InstallmentPlanForm
          prefill={prefill}
          onTypeChange={setChosenType}
          currentMonth={currentMonth}
          hasOpenCycle={Boolean(openCycle)}
          onDone={close}
        />
      )}
    </Modal>
  );
}
