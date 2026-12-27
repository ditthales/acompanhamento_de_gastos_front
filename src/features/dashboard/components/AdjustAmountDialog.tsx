import { Alert, Button, Center, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { useBudgetWatch } from '@/features/budgets/hooks/useCycleBudgets';
import { withOverruns } from '@/features/budgets/lib/overruns';
import { useRecurringList } from '@/features/recurring/hooks/useRecurring';
import type { RecurringTemplate } from '@/features/recurring/types';
import { SplitEditor } from '@/features/split-rules/components/SplitEditor';
import { splitChange, splitError, splitStateFrom } from '@/features/split-rules/lib/split-editor';
import { useTransaction, useUpdateTransaction } from '@/features/transactions/hooks/useTransaction';
import type { TransactionDetail, UpdateTransactionBody } from '@/features/transactions/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { RecurringItem } from '../hooks/useChecklist';

/**
 * "Mudar valor neste ciclo" (FE-132): o valor de um item recorrente só neste ciclo, para a conta que
 * muda todo mês. Dividido, mostra também as partes. O cadastro e os outros ciclos não mudam, e
 * editar o cadastro depois não apaga o ajuste (D-022).
 */
export function AdjustAmountDialog({
  item,
  onClose,
}: {
  item: RecurringItem | null;
  onClose: () => void;
}) {
  return (
    <Modal
      opened={item !== null}
      onClose={onClose}
      title={item ? t('dashboard.checklist.amountDialog.title', { label: item.label }) : ''}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      {item && <Loaded key={item.item_id} item={item} onClose={onClose} />}
    </Modal>
  );
}

/** O checklist só traz o total: a divisão vem do lançamento, e o valor do cadastro, do recorrente. */
function Loaded({ item, onClose }: { item: RecurringItem; onClose: () => void }) {
  const detail = useTransaction(item.item_id);
  const templates = useRecurringList();
  const error = detail.error ?? templates.error;
  if (detail.data && templates.data) {
    const template = templates.data.items.find((r) => r.id === item.recurring_template_id);
    return <AmountForm tx={detail.data} template={template} onClose={onClose} />;
  }
  if (error) return <Text role="alert">{errorMessage(error)}</Text>;
  return (
    <Center py="lg">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}

function AmountForm({
  tx: current,
  template,
  onClose,
}: {
  tx: TransactionDetail;
  template: RecurringTemplate | undefined;
  onClose: () => void;
}) {
  // Como estava ao abrir (FE-152): se mudar em outro aparelho, só vai no salvar o que se mexeu aqui.
  const [tx] = useState(current);
  const update = useUpdateTransaction();
  const watchBudgets = useBudgetWatch();
  const [amount, setAmount] = useState<number | null>(tx.amount_cents);
  const [initialSplit] = useState(() => splitStateFrom(tx, tx.amount_cents));
  const [split, setSplit] = useState(initialSplit);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const valid = amount !== null && amount > 0;
  const label = tx.description;

  const save = async (body: UpdateTransactionBody, message: string) => {
    setFormError(null);
    const overBudget = watchBudgets(tx.cycle_id);
    try {
      await update.mutateAsync({ id: tx.id, fromCycleId: tx.cycle_id, body });
    } catch (error) {
      setFormError(errorMessage(error));
      return;
    }
    toast.success(withOverruns(message, await overBudget()));
    onClose();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    // Partes maiores que o valor: o editor já mostra o motivo.
    if (!valid || splitError(split, amount) !== null) return;
    const body: UpdateTransactionBody = {
      ...(amount !== tx.amount_cents && { amount_cents: amount }),
      ...splitChange(
        { state: initialSplit, amountCents: tx.amount_cents },
        { state: split, amountCents: amount },
      ),
    };
    if (Object.keys(body).length === 0) onClose();
    else void save(body, t('dashboard.checklist.amountDialog.saved', { label }));
  };

  return (
    <form noValidate onSubmit={onSubmit}>
      <Stack gap="md">
        <Text size="sm">{t('dashboard.checklist.amountDialog.body')}</Text>
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <MoneyInput
          label={t('dashboard.checklist.amountDialog.amount')}
          description={
            template &&
            t('dashboard.checklist.amountDialog.registered', {
              value: formatMoney(template.amount_cents),
            })
          }
          required
          data-autofocus
          value={amount}
          onChange={setAmount}
          error={submitted && !valid ? t('recurring.validation.amount') : undefined}
        />
        {initialSplit.mode !== 'mine' && (
          <SplitEditor amountCents={amount} value={split} onChange={setSplit} />
        )}
        {tx.custom_amount && (
          <Button
            variant="subtle"
            size="compact-sm"
            style={{ alignSelf: 'flex-start' }}
            disabled={update.isPending}
            onClick={() =>
              void save(
                { custom_amount: false },
                t('dashboard.checklist.amountDialog.restored', { label }),
              )
            }
          >
            {t('dashboard.checklist.amountDialog.restore')}
          </Button>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={update.isPending}>
            {t('dashboard.checklist.amountDialog.confirm')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
