import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import type { PutPrepaidShareBody } from '../schemas';
import type { PrepaidCard, PrepaidCardShare, PrepaidCardShareList } from '../types';
import { prepaidErrors } from './usePrepaidMovement';

const sharesUrl = (ws: string, cardId: string) =>
  `${wsPath(ws)}/prepaid-cards/${encodeURIComponent(cardId)}/shares`;

/** Todas as pessoas ligadas a uma conta, e o que cada uma vê do cartão (BE-205). Só para o dono. */
export function useCardShares(cardId: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.prepaidShares(ws ?? '', cardId),
    queryFn: ({ signal }) => api.get<PrepaidCardShareList>(sharesUrl(ws!, cardId), { signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/** Qual das chaves mudou, e para onde: é o que o aviso conta. */
function changeMessage(
  { name, shared, show_movements }: PrepaidCardShare,
  before: PrepaidCardShare,
  card: string,
): string {
  if (shared !== before.shared) {
    return t(shared ? 'prepaid.sharing.shown' : 'prepaid.sharing.hidden', { name, card });
  }
  return t(show_movements ? 'prepaid.sharing.movementsShown' : 'prepaid.sharing.movementsHidden', {
    name,
    card,
  });
}

/**
 * Muda o que uma pessoa vê do cartão (`PUT` ou `DELETE …/shares/{personId}`). A chave muda na hora e volta
 * se a API recusar. "Desfazer" devolve as duas chaves como estavam.
 */
export function useChangeShare(card: Pick<PrepaidCard, 'id' | 'name'>) {
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  const qc = useQueryClient();
  const key = keys.prepaidShares(ws, card.id);
  const show = (share: PrepaidCardShare) =>
    qc.setQueryData<PrepaidCardShareList>(
      key,
      (list) =>
        list && { items: list.items.map((s) => (s.person_id === share.person_id ? share : s)) },
    );

  const mutation = useMutation({
    mutationFn: async ({ next }: { next: PrepaidCardShare; before: PrepaidCardShare }) => {
      const url = `${sharesUrl(ws, card.id)}/${encodeURIComponent(next.person_id)}`;
      if (!next.shared) return api.delete<void>(url);
      const body: PutPrepaidShareBody = { show_movements: next.show_movements };
      await api.put<PrepaidCardShare>(url, body);
    },
    // Duas chaves tocadas em seguida vão uma depois da outra, e a última vale.
    scope: { id: `prepaid-shares-${card.id}` },
    onMutate: async ({ next }) => {
      await qc.cancelQueries({ queryKey: key });
      show(next);
    },
    onError: (error, { before }) => {
      show(before);
      toast.error(errorMessage(error, prepaidErrors));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  const change = (before: PrepaidCardShare, next: PrepaidCardShare) =>
    mutation.mutate(
      { before, next },
      {
        onSuccess: () =>
          toast.success(changeMessage(next, before, card.name), {
            onUndo: () => mutation.mutate({ before: next, next: before }),
          }),
      },
    );
  return { change };
}
