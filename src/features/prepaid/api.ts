import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreatePrepaidCardBody, UpdatePrepaidCardBody } from './schemas';
import type { PrepaidCard, PrepaidCardList } from './types';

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
  return useQuery({
    queryKey: keys.prepaidCard(ws ?? '', id ?? ''),
    queryFn: ({ signal }) => api.get<PrepaidCard>(cardUrl(ws!, id!), { signal }),
    enabled: ws !== null && !!id,
  });
}

/** Toda escrita invalida a lista e os cartões, pelo prefixo. Nunca os ciclos: o pré-pago não entra neles. */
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
