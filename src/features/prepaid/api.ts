import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreatePrepaidCardBody, UpdatePrepaidCardBody } from './schemas';
import type { PrepaidCard, PrepaidCardList, PrepaidMovementList } from './types';

const cardUrl = (ws: string, id: string) => `${wsPath(ws)}/prepaid-cards/${encodeURIComponent(id)}`;

/** Cartões pré-pagos do espaço, arquivados inclusive, por nome (BE-204). */
export function usePrepaidCards() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.prepaidCards(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<PrepaidCardList>(`${wsPath(ws!)}/prepaid-cards`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/** Um cartão pré-pago, arquivado ou não (BE-204). */
export function usePrepaidCard(id: string | null | undefined) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const listKey = keys.prepaidCards(ws ?? '');
  return useQuery({
    queryKey: keys.prepaidCard(ws ?? '', id ?? ''),
    queryFn: ({ signal }) => api.get<PrepaidCard>(cardUrl(ws!, id!), { signal }),
    // Vindo da lista, o cartão já está aqui: "Gastei" abre pronto para digitar.
    initialData: () =>
      qc.getQueryData<PrepaidCardList>(listKey)?.items.find((card) => card.id === id),
    initialDataUpdatedAt: () => qc.getQueryState(listKey)?.dataUpdatedAt,
    enabled: ws !== null && !!id,
  });
}

const MOVEMENTS_PAGE = 20;

/** O que entrou e saiu do cartão, do mais novo para o mais antigo, em páginas (BE-204). */
export function usePrepaidMovements(cardId: string) {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: keys.prepaidMovements(ws ?? '', cardId),
    queryFn: ({ pageParam, signal }) =>
      api.get<PrepaidMovementList>(`${cardUrl(ws!, cardId)}/movements`, {
        query: { limit: MOVEMENTS_PAGE, cursor: pageParam ?? undefined },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: ws !== null,
    select: (data) => data.pages.flatMap((page) => page.items),
  });
}

/** Toda escrita no cartão invalida a lista e os cartões, pelo prefixo. Nunca os ciclos: o pré-pago não entra neles. */
const invalidatePrepaid = (qc: QueryClient, ws: string) =>
  qc.invalidateQueries({ queryKey: keys.prepaidCards(ws) });

/** `POST {ws}/prepaid-cards` (BE-204). */
export function useCreatePrepaidCard() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePrepaidCardBody) =>
      api.post<PrepaidCard>(`${wsPath(ws!)}/prepaid-cards`, body),
    onSuccess: () => invalidatePrepaid(qc, ws!),
  });
}

/** `PATCH {ws}/prepaid-cards/{id}` (BE-204), também para restaurar (`{ archived: false }`). */
export function useUpdatePrepaidCard() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePrepaidCardBody }) =>
      api.patch<PrepaidCard>(cardUrl(ws!, id), body),
    onSuccess: () => invalidatePrepaid(qc, ws!),
  });
}

/** `DELETE {ws}/prepaid-cards/{id}` (BE-204): arquiva. Os movimentos ficam. */
export function useArchivePrepaidCard() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(cardUrl(ws!, id)),
    onSuccess: () => invalidatePrepaid(qc, ws!),
  });
}
