import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage, isApiError, type ErrorMessageOverrides } from '@/api/errors';
import { keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { CreatePrepaidMovementBody, UpdatePrepaidMovementBody } from '../schemas';
import type {
  PrepaidCard,
  PrepaidCardList,
  PrepaidMovement,
  PrepaidMovementResult,
} from '../types';

/** Motivos de recusa de um gasto, recarga ou conferência (BE-204). */
export const prepaidErrors: ErrorMessageOverrides = {
  issues: {
    future_date: t('prepaid.errors.futureDate'),
    archived_reference: t('prepaid.errors.archived'),
  },
};

/**
 * Toda escrita num movimento devolve o cartão com o saldo novo: ele vai direto para a página e para a
 * lista, e só os lançamentos são buscados de novo. Nada do ciclo é invalidado, porque nada muda nele.
 */
async function applyCard(qc: QueryClient, ws: string, card: PrepaidCard): Promise<void> {
  // Uma busca que saiu antes da escrita traria o saldo velho por cima.
  await qc.cancelQueries({ queryKey: keys.prepaidCards(ws) });
  qc.setQueryData<PrepaidCard>(keys.prepaidCard(ws, card.id), card);
  qc.setQueryData<PrepaidCardList>(
    keys.prepaidCards(ws),
    (list) => list && { ...list, items: list.items.map((c) => (c.id === card.id ? card : c)) },
  );
  void qc.invalidateQueries({ queryKey: keys.prepaidMovements(ws, card.id) });
}

/** As escritas nos movimentos de um cartão (BE-204). Os avisos ficam com quem chama. */
function usePrepaidWrites(cardId: string) {
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  const qc = useQueryClient();
  const cardUrl = `${wsPath(ws)}/prepaid-cards/${encodeURIComponent(cardId)}`;
  const movementUrl = (id: string) => `${wsPath(ws)}/prepaid-movements/${encodeURIComponent(id)}`;
  const patch = (id: string, body: UpdatePrepaidMovementBody) =>
    api.patch<PrepaidMovementResult>(movementUrl(id), body);
  const onSuccess = ({ card }: PrepaidMovementResult) => applyCard(qc, ws, card);

  const create = useMutation({
    mutationFn: async (body: CreatePrepaidMovementBody & { id: string }) => {
      try {
        return await api.post<PrepaidMovementResult>(`${cardUrl}/movements`, body);
      } catch (error) {
        // A resposta do primeiro envio se perdeu, mas ele foi gravado: fica valendo o que está na tela.
        if (!isApiError(error) || error.code !== 'DUPLICATE_ID') throw error;
        const { id, amount_cents, occurred_on, description } = body;
        return patch(id, { amount_cents, occurred_on, description });
      }
    },
    onSuccess,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePrepaidMovementBody }) => patch(id, body),
    onSuccess,
  });
  const check = useMutation({
    mutationFn: (balance_cents: number) =>
      api.put<PrepaidMovementResult>(`${cardUrl}/balance`, { balance_cents }),
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<PrepaidCard>(movementUrl(id)),
    onSuccess: (card) => applyCard(qc, ws, card),
  });
  return { create, update, check, remove };
}

type Editable = PrepaidMovement & { kind: 'spend' | 'topup' };
/** Gasto e recarga se corrigem; ajuste só se apaga, e o saldo inicial não muda. */
export const isEditable = (m: PrepaidMovement): m is Editable =>
  m.kind === 'spend' || m.kind === 'topup';

const valuesOf = ({ amount_cents, occurred_on, description }: PrepaidMovement) => ({
  amount_cents: Math.abs(amount_cents),
  occurred_on,
  description,
});

/** Lançar, corrigir, apagar e conferir, cada um com o aviso do saldo novo e o seu "Desfazer". */
export function usePrepaidMovement(card: Pick<PrepaidCard, 'id' | 'name'>) {
  const { create, update, check, remove } = usePrepaidWrites(card.id);
  const undoing = (action: () => Promise<unknown>) => () =>
    void action().catch((error: unknown) => toast.error(errorMessage(error, prepaidErrors)));
  const balance = ({ balance_cents }: PrepaidCard) => formatMoney(balance_cents);

  return {
    saving: create.isPending || update.isPending || check.isPending,
    removing: remove.isPending,

    save: async (body: CreatePrepaidMovementBody & { id: string }) => {
      const { movement, card: updated } = await create.mutateAsync(body);
      toast.success(
        t(body.kind === 'topup' ? 'prepaid.movement.toppedUp' : 'prepaid.movement.spent', {
          amount: formatMoney(body.amount_cents),
          name: card.name,
          balance: balance(updated),
        }),
        { onUndo: undoing(() => remove.mutateAsync(movement.id)) },
      );
    },

    edit: async (movement: PrepaidMovement, body: UpdatePrepaidMovementBody) => {
      const { card: updated } = await update.mutateAsync({ id: movement.id, body });
      toast.success(t('prepaid.movement.edited', { balance: balance(updated) }), {
        onUndo: undoing(() => update.mutateAsync({ id: movement.id, body: valuesOf(movement) })),
      });
    },

    checkBalance: async (cents: number) => {
      const { movement, card: updated } = await check.mutateAsync(cents);
      toast.success(t('prepaid.check.done', { name: card.name, balance: balance(updated) }), {
        onUndo: undoing(() => remove.mutateAsync(movement.id)),
      });
    },

    /** Um ajuste não dá para criar de novo com a mesma data: ele pede confirmação, e não tem "Desfazer". */
    erase: async (movement: PrepaidMovement) => {
      const updated = await remove.mutateAsync(movement.id);
      const { id } = movement;
      toast.success(
        t('prepaid.movement.deleted', { balance: balance(updated) }),
        isEditable(movement)
          ? {
              onUndo: undoing(() =>
                create.mutateAsync({ id, kind: movement.kind, ...valuesOf(movement) }),
              ),
            }
          : {},
      );
    },
  };
}
