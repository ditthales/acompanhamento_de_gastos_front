import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useLocation, useSearchParams, type NavigateOptions } from 'react-router';
import { useCurrentMonth } from '@/features/installments/hooks/useCurrentMonth';
import { newRow, type SplitState } from '@/features/split-rules/lib/split-editor';
import { t } from '@/i18n/pt-BR';
import type { RecurringFormValues } from '../schemas';
import { RecurringForm } from './RecurringForm';

/** `?dialog=recorrente` abre um item recorrente novo de qualquer tela (FE-129). */
export const NEW_RECURRING_DIALOG = 'recorrente';

/** O que já foi digitado no lançamento ("É recorrente?"). */
export interface RecurringDraft {
  values: Partial<RecurringFormValues>;
  split: SplitState;
}

export function recurringDialogParams(current: URLSearchParams) {
  const next = new URLSearchParams(current);
  next.set('dialog', NEW_RECURRING_DIALOG);
  return next;
}

/**
 * O rascunho vai no estado da navegação, e não na URL como no parcelado: a divisão manual tem várias
 * linhas, e pessoas e valores não precisam aparecer no endereço.
 */
export const withRecurringDraft = (draft: RecurringDraft): NavigateOptions => ({
  state: { recurringDraft: draft },
});

function draftFrom(state: unknown): RecurringDraft | undefined {
  const draft = (state as { recurringDraft?: RecurringDraft } | null)?.recurringDraft;
  if (!draft) return undefined;
  // O estado sobrevive ao recarregar a página, e as chaves das linhas recomeçam: gera novas.
  const rows = draft.split.rows.map((row) => ({ ...row, key: newRow().key }));
  return { ...draft, split: { ...draft.split, rows } };
}

/** Diálogo "Novo item recorrente", montado no `Layout`. Fechar não cria nada. */
export function RecurringDialog() {
  const [params, setParams] = useSearchParams();
  const state: unknown = useLocation().state;
  const opened = params.get('dialog') === NEW_RECURRING_DIALOG;
  const { currentMonth, ready } = useCurrentMonth(opened);
  const small = useMediaQuery('(max-width: 40em)');
  const draft = opened ? draftFrom(state) : undefined;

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
      title={t('recurring.newTitle')}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {opened && ready && (
        <RecurringForm
          currentMonth={currentMonth}
          initial={draft?.values}
          startingSplit={draft?.split}
          onDone={close}
        />
      )}
    </Modal>
  );
}
