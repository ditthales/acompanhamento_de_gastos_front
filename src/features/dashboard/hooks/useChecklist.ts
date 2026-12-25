import {
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { ChecklistItem, CycleChecklist, Statement } from '@/features/cycles/types';
import type { Transaction, TransactionList } from '@/features/transactions/types';
import { wsPath } from '@/features/workspace/api';

/** Checklist do ciclo (BE-059). `pendingOnly` filtra no servidor; a chave fica abaixo de `keys.checklist`. */
export function useChecklist(cycleId: string, { pendingOnly = false, enabled = true } = {}) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: [...keys.checklist(ws ?? '', cycleId), { pendingOnly }] as const,
    queryFn: ({ signal }) =>
      api.get<CycleChecklist>(`${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/checklist`, {
        query: pendingOnly ? { pending_only: true } : undefined,
        signal,
      }),
    enabled: ws !== null && enabled,
  });
}

export type StatementItem = Extract<ChecklistItem, { item_kind: 'statement' }>;

/** Itens que a caixa marca: fatura ou lançamento. */
export type SettleableItem = Extract<ChecklistItem, { item_kind: 'statement' | 'transaction' }>;

/** Lançamento que veio de um recorrente: o valor muda só neste ciclo (FE-132). */
export type RecurringItem = Extract<ChecklistItem, { item_kind: 'transaction' }>;

export const isRecurringItem = (item: ChecklistItem): item is RecurringItem =>
  item.item_kind === 'transaction' && item.recurring_template_id !== null;

/** Parcela de um parcelamento: dá para excluí-lo pelo menu (FE-138). */
export type InstallmentItem = RecurringItem & { installment_plan_id: string };

export const isInstallmentItem = (item: ChecklistItem): item is InstallmentItem =>
  item.item_kind === 'transaction' && Boolean(item.installment_plan_id);

/** Saldo com uma pessoa, a receber ou a pagar: a caixa abre "Registrar acerto" (FE-071, FE-080). */
export type PersonItem = Extract<ChecklistItem, { item_kind: 'receivable' | 'payable' }>;

export const isSettleable = (item: ChecklistItem): item is SettleableItem =>
  item.item_kind === 'statement' || item.item_kind === 'transaction';

export const isPersonItem = (item: ChecklistItem): item is PersonItem =>
  item.item_kind === 'receivable' || item.item_kind === 'payable';

export interface SettleVariables {
  item: SettleableItem;
  /** `true` marca como pago/recebido; `false` desfaz. */
  settled: boolean;
  /** Total pago da fatura (`settled_amount_cents`). Sem ele, o valor inteiro. */
  amountCents?: number | null;
  /**
   * Troca o pagamento mesmo que a fatura já esteja paga: a API não muda uma fatura quitada, então
   * apaga o registro antes. Usado pelo "Desfazer".
   */
  replace?: boolean;
}

const settlePath = (ws: string, item: SettleableItem) =>
  `${wsPath(ws)}/${item.item_kind === 'statement' ? 'statements' : 'transactions'}/${encodeURIComponent(item.item_id)}/settle`;

/**
 * Marca ou desmarca um item do checklist, pelo endpoint do `item_kind` (FE-041):
 * fatura → `statements/{id}/settle` (BE-062/063); conta ou receita → `transactions/{id}/settle`
 * (BE-075/076). Otimista: a caixa muda na hora em todas as listas do checklist do ciclo; se a API
 * falhar, volta como estava. Num lançamento, o otimista vale também nas listas de lançamentos e no
 * detalhe (FE-054). No fim invalida o ciclo (resumo, checklist, gráficos) e os lançamentos.
 */
export function useSettleItem(cycleId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const checklistKey = keys.checklist(ws ?? '', cycleId);

  return useMutation({
    mutationFn: async ({ item, settled, amountCents, replace }: SettleVariables) => {
      const path = settlePath(ws!, item);
      if (!settled) return api.delete<Statement | Transaction>(path);
      if (replace && item.item_kind === 'statement') await api.delete<Statement>(path);
      const body =
        item.item_kind === 'statement' && amountCents != null
          ? { settled_amount_cents: amountCents }
          : undefined;
      return api.post<Statement | Transaction>(path, body);
    },
    onMutate: async ({ item, settled, amountCents }) => {
      await qc.cancelQueries({ queryKey: checklistKey });
      const previous = qc.getQueriesData<CycleChecklist>({ queryKey: checklistKey });
      const patch = (i: ChecklistItem): ChecklistItem => {
        if (i.item_kind !== item.item_kind || i.item_id !== item.item_id) return i;
        if (i.item_kind !== 'statement') {
          return { ...i, is_settled: settled, pending_cents: settled ? 0 : i.amount_cents };
        }
        const paid = settled ? (amountCents ?? i.amount_cents) : null;
        const pending = paid === null ? i.amount_cents : Math.max(i.amount_cents - paid, 0);
        return {
          ...i,
          is_settled: settled && pending === 0,
          pending_cents: pending,
          status: !settled ? 'open' : pending > 0 ? 'partial' : 'paid',
          settled_amount_cents: paid,
        };
      };
      qc.setQueriesData<CycleChecklist>({ queryKey: checklistKey }, (data) =>
        data ? { expenses: data.expenses.map(patch), incomes: data.incomes.map(patch) } : data,
      );
      let previousTransactions: [QueryKey, unknown][] = [];
      if (item.item_kind === 'transaction') {
        const transactionsKey = ['ws', ws ?? '', 'transactions'];
        await qc.cancelQueries({ queryKey: transactionsKey });
        previousTransactions = qc.getQueriesData({ queryKey: transactionsKey });
        const patchTx = <T extends Transaction>(tx: T): T =>
          tx.id === item.item_id
            ? { ...tx, is_settled: settled, settled_at: settled ? new Date().toISOString() : null }
            : tx;
        qc.setQueriesData<InfiniteData<TransactionList> | Transaction>(
          { queryKey: transactionsKey },
          (data) => {
            if (!data) return data;
            if ('pages' in data) {
              return {
                ...data,
                pages: data.pages.map((page) => ({ ...page, items: page.items.map(patchTx) })),
              };
            }
            return patchTx(data);
          },
        );
      }
      return { previous: [...previous, ...previousTransactions] };
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.previous ?? []) qc.setQueryData<unknown>(key, data);
    },
    onSettled: () => invalidateCycle(qc, ws!, cycleId),
  });
}
