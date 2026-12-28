import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import type { SharedPrepaidCardList, SharedPrepaidMovementList } from '../types';

const cardsPath = (personId: string) => `/v1/debts/${encodeURIComponent(personId)}/prepaid-cards`;
const isGone = (error: unknown) => isApiError(error) && error.status === 404;

/**
 * Os cartões pré-pagos que a dona da conta me mostra (BE-205). Perder o acesso é o mesmo que não ter
 * nenhum: o bloco some, sem erro.
 */
export function useSharedPrepaid(personId: string) {
  return useQuery({
    queryKey: keys.debtPrepaid(personId),
    queryFn: ({ signal }) =>
      api
        .get<SharedPrepaidCardList>(cardsPath(personId), { signal })
        .catch((error: unknown): SharedPrepaidCardList => {
          if (isGone(error)) return { items: [] };
          throw error;
        }),
    select: (data) => data.items,
  });
}

const PAGE = 20;

/** Os lançamentos de um cartão, quando ela os mostra. Deixou de mostrar: a lista de cartões está velha. */
export function useSharedPrepaidMovements(personId: string, cardId: string) {
  const qc = useQueryClient();
  return useInfiniteQuery({
    queryKey: keys.debtPrepaidMovements(personId, cardId),
    queryFn: ({ pageParam, signal }) =>
      api
        .get<SharedPrepaidMovementList>(
          `${cardsPath(personId)}/${encodeURIComponent(cardId)}/movements`,
          { query: { limit: PAGE, cursor: pageParam ?? undefined }, signal },
        )
        .catch((error: unknown): SharedPrepaidMovementList => {
          if (!isGone(error)) throw error;
          void qc.invalidateQueries({ queryKey: keys.debtPrepaid(personId), exact: true });
          return { items: [], next_cursor: null };
        }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.items),
  });
}
