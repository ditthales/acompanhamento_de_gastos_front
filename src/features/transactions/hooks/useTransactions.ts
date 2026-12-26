import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { canSearch, toQuery, type TransactionFilters } from '../lib/filters';
import type { Transaction, TransactionList } from '../types';

/**
 * Lançamentos do ciclo com os filtros da tela (BE-070), em páginas pelo `next_cursor`. A chave
 * fica abaixo de `['ws', ws, 'transactions']`, que o `invalidateCycle` invalida inteira.
 */
export function useCycleTransactions(cycleId: string, filters: TransactionFilters) {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: keys.transactions(ws ?? '', { cycle_id: cycleId, ...filters }),
    queryFn: ({ pageParam, signal }) =>
      api.get<TransactionList>(`${wsPath(ws!)}/transactions`, {
        query: { cycle_id: cycleId, ...toQuery(filters), cursor: pageParam ?? undefined },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: ws !== null,
  });
}

/** Resultados por página na busca do histórico. */
const SEARCH_PAGE = 50;

/**
 * Busca em todos os ciclos (FE-120, BE-160). O `signal` cancela a chamada anterior quando o texto
 * muda, e a resposta anterior fica na tela até a nova chegar.
 */
export function useTransactionSearch(filters: TransactionFilters) {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: keys.transactions(ws ?? '', { search: true, ...filters }),
    queryFn: ({ pageParam, signal }) =>
      api.get<TransactionList>(`${wsPath(ws!)}/transactions`, {
        query: { ...toQuery(filters), limit: SEARCH_PAGE, cursor: pageParam ?? undefined },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled: ws !== null && canSearch(filters),
  });
}

/** As páginas concatenadas, sem repetir `id` (um lançamento novo pode empurrar o cursor). */
export function mergePages(pages: readonly TransactionList[] | undefined): Transaction[] {
  const seen = new Set<string>();
  const items: Transaction[] = [];
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}
