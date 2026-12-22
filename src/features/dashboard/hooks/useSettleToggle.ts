import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useSettleItem, type SettleableItem } from './useChecklist';

/**
 * Marca ou desmarca um item com o aviso de sucesso e o "Desfazer", igual no checklist e na lista de
 * lançamentos. Numa fatura, desfazer volta ao valor pago que estava registrado, inclusive o de um
 * pagamento em parte (FE-085).
 */
export function useSettleToggle(cycleId: string) {
  const settle = useSettleItem(cycleId);
  const onError = (error: unknown) => toast.error(errorMessage(error));

  return (
    item: SettleableItem,
    settled: boolean,
    { amountCents, onSettled }: { amountCents?: number; onSettled?: () => void } = {},
  ) => {
    const previous =
      item.item_kind === 'statement'
        ? { settled: item.status !== 'open', amountCents: item.settled_amount_cents }
        : { settled: item.is_settled };
    settle.mutate(
      { item, settled, amountCents },
      {
        onSuccess: (result) => {
          let message;
          if (!settled) {
            message = t('dashboard.checklist.unpaid', { label: item.label });
          } else if ('pending_cents' in result && result.status === 'partial') {
            message = t('dashboard.checklist.paidPartial', {
              label: item.label,
              paid: formatMoney(result.settled_amount_cents ?? 0),
              missing: formatMoney(result.pending_cents),
            });
          } else {
            message = t(
              item.type === 'income' ? 'dashboard.checklist.received' : 'dashboard.checklist.paid',
              { label: item.label },
            );
          }
          toast.success(message, {
            onUndo: () => settle.mutate({ item, ...previous, replace: settled }, { onError }),
          });
        },
        onError,
        onSettled,
      },
    );
  };
}
