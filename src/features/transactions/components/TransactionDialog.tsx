import { Anchor, Modal, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { IconHistory } from '@tabler/icons-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { itemHistoryPath } from '@/features/audit/lib/audit-filters';
import { Can, useCan } from '@/features/auth/guards';
import { NEW_CYCLE_DIALOG } from '@/features/cycles/components/NewCycleDialog';
import { useCycle } from '@/features/cycles/api';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import { planDialogParams } from '@/features/installments/components/InstallmentPlanDialog';
import {
  recurringDialogParams,
  withRecurringDraft,
} from '@/features/recurring/components/RecurringDialog';
import { errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { hold } from '../lib/outbox';
import { sharedFrom } from '../lib/parse-shared';
import { useOutbox } from '../hooks/useOutbox';
import { useTransaction } from '../hooks/useTransaction';
import { TransactionForm, type TransactionPrefill } from './TransactionForm';
import { QUEUED_TRANSACTION_DIALOG } from './WaitingTransactions';
import classes from './TransactionForm.module.css';

/** `?dialog=lancamento` abre o lançamento rápido de qualquer tela (FE-051). */
export const NEW_TRANSACTION_DIALOG = 'lancamento';

/** `?dialog=editar&id=…` abre a edição de um lançamento (FE-053). */
export const EDIT_TRANSACTION_DIALOG = 'editar';

/** Parâmetros que preenchem o lançamento novo (a quitação de um parcelamento, FE-062). */
export const TRANSACTION_PREFILL_PARAMS = {
  description: 'descricao',
  /** `conta` é de quem está logado (`AccountBoundary`, FE-174). */
  account: 'onde',
  category: 'categoria',
  type: 'lancar',
  person: 'pessoa',
} as const;

/** `?lancar=receita`: o lançamento novo começa em Receita (a quitação do que recebo, FE-135). */
const INCOME = 'receita';

/** `?dialog=lancamento` com descrição, conta, categoria, tipo e pessoa preenchidos. */
export function transactionDialogParams(current: URLSearchParams, prefill: TransactionPrefill) {
  const next = new URLSearchParams(current);
  next.set('dialog', NEW_TRANSACTION_DIALOG);
  const set = (key: string, value: string | null | undefined) => {
    if (value) next.set(key, value);
    else next.delete(key);
  };
  set(TRANSACTION_PREFILL_PARAMS.description, prefill.description);
  set(TRANSACTION_PREFILL_PARAMS.account, prefill.account_id);
  set(TRANSACTION_PREFILL_PARAMS.category, prefill.category_id);
  set(TRANSACTION_PREFILL_PARAMS.type, prefill.type === 'income' ? INCOME : null);
  set(TRANSACTION_PREFILL_PARAMS.person, prefill.counterparty_person_id);
  return next;
}

function prefillFrom(params: URLSearchParams): TransactionPrefill | undefined {
  const prefill: TransactionPrefill = {
    description: params.get(TRANSACTION_PREFILL_PARAMS.description) ?? undefined,
    account_id: params.get(TRANSACTION_PREFILL_PARAMS.account) ?? undefined,
    category_id: params.get(TRANSACTION_PREFILL_PARAMS.category) ?? undefined,
    type: params.get(TRANSACTION_PREFILL_PARAMS.type) === INCOME ? 'income' : undefined,
    counterparty_person_id: params.get(TRANSACTION_PREFILL_PARAMS.person) ?? undefined,
  };
  return Object.values(prefill).some(Boolean) ? prefill : undefined;
}

/**
 * Diálogo do lançamento rápido, montado no `Layout` e aberto pelo "+ Lançamento" do cabeçalho
 * no ciclo selecionado. "Criar ciclo" troca para o diálogo de novo ciclo com o mês preenchido.
 */
export function TransactionDialog() {
  const [params, setParams] = useSearchParams();
  const dialog = params.get('dialog');
  const shared = sharedFrom(useLocation().state);
  // Sem conexão, só o lançamento novo funciona (FE-157): nem edição, nem os diálogos vizinhos.
  const connected = useCan('editor');
  const editId = dialog === EDIT_TRANSACTION_DIALOG && connected ? params.get('id') : null;
  const queuedId = dialog === QUEUED_TRANSACTION_DIALOG ? params.get('id') : null;
  const opened = dialog === NEW_TRANSACTION_DIALOG || editId !== null || queuedId !== null;
  const detail = useTransaction(editId);
  // De um ciclo fechado, o lançamento abre só para consulta (FE-120).
  const cycle = useCycle(detail.data?.cycle_id);
  const { cycleId } = useSelectedCycle();
  // No celular, o formulário ocupa a tela toda.
  const small = useMediaQuery('(max-width: 40em)');

  const close = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('dialog');
        next.delete('id');
        for (const key of Object.values(TRANSACTION_PREFILL_PARAMS)) next.delete(key);
        return next;
      },
      { replace: true },
    );

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t(
        queuedId
          ? 'outbox.editTitle'
          : !editId
            ? 'transactions.form.title'
            : cycle.data?.status === 'closed'
              ? 'transactions.edit.readOnlyTitle'
              : 'transactions.edit.title',
      )}
      size="lg"
      fullScreen={small}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {editId && detail.isLoadingError && (
        <Text role="alert">
          {isApiError(detail.error) && detail.error.status === 404
            ? t('transactions.edit.notFound')
            : errorMessage(detail.error)}
        </Text>
      )}
      {editId && !detail.isLoadingError && (!detail.data || cycle.isPending) && (
        <Stack gap="sm" role="status" aria-label={t('transactions.edit.loading')}>
          <Skeleton height={36} />
          <Skeleton height={36} />
          <Skeleton height={36} />
        </Stack>
      )}
      {editId && detail.data && !cycle.isPending && (
        <>
          <TransactionForm
            key={detail.data.id}
            transaction={detail.data}
            defaultCycleId={detail.data.cycle_id}
            readOnlyCycle={cycle.data?.status === 'closed' ? cycle.data : undefined}
            onClose={close}
            onCreateCycle={() => undefined}
          />
          <Can role="owner" evenArchived>
            <Anchor
              component={Link}
              to={itemHistoryPath(detail.data.id)}
              size="sm"
              className={classes.history}
            >
              <IconHistory size={16} stroke={1.6} aria-hidden="true" />
              {t('audit.transactionLink')}
            </Anchor>
          </Can>
        </>
      )}
      {queuedId && <QueuedTransaction key={queuedId} id={queuedId} onClose={close} />}
      {dialog === NEW_TRANSACTION_DIALOG && (
        <TransactionForm
          defaultCycleId={cycleId}
          prefill={shared ?? prefillFrom(params)}
          onClose={close}
          onCreateCycle={(referenceMonth) =>
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.set('dialog', NEW_CYCLE_DIALOG);
              next.set('mes', referenceMonth.slice(0, 7));
              return next;
            })
          }
          onInstallments={
            connected
              ? (prefill) =>
                  setParams((current) => planDialogParams(current, prefill), { replace: true })
              : undefined
          }
          onRecurring={
            connected
              ? (draft) =>
                  setParams(recurringDialogParams, { replace: true, ...withRecurringDraft(draft) })
              : undefined
          }
        />
      )}
    </Modal>
  );
}

/**
 * Corrige um lançamento da fila (FE-157). Enquanto está aberto, ele não é enviado. Se outra janela o enviar
 * no meio, o que a pessoa digitou continua aqui, e salvar manda a correção.
 */
function QueuedTransaction({ id, onClose }: { id: string; onClose: () => void }) {
  const waiting = useOutbox().find((i) => i.id === id);
  const [item, setItem] = useState(waiting);
  if (!item && waiting) setItem(waiting);
  useEffect(() => hold(id), [id]);
  if (!item) return <Text role="alert">{t('outbox.gone')}</Text>;
  return (
    <TransactionForm
      queued={item}
      defaultCycleId={item.body.cycle_id ?? null}
      onClose={onClose}
      onCreateCycle={() => undefined}
    />
  );
}
