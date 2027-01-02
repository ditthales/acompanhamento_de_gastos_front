import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateRecurringBody, UpdateRecurringBody } from '../schemas';
import type {
  CreatedRecurringTemplate,
  RecurringTemplateList,
  UpdatedRecurringTemplate,
} from '../types';

function useWs(): string {
  const { workspaceId } = useSession();
  return workspaceId ?? '';
}

const templatePath = (ws: string, id: string) =>
  `${wsPath(ws)}/recurring-templates/${encodeURIComponent(id)}`;

/**
 * Toda escrita invalida os modelos (a tela e os bloqueios de arquivar conta) e as renovações próximas. Quando gerou ou
 * corrigiu lançamentos (`count > 0`), invalida também os ciclos (resumo, checklist, gráficos) e
 * as listas de lançamentos, e as pessoas (saldos), porque um modelo dividido gera partes.
 */
async function invalidateRecurring(qc: QueryClient, ws: string, count: number) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: keys.recurring(ws) }),
    qc.invalidateQueries({ queryKey: keys.renewals(ws) }),
    ...(count > 0
      ? [
          qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
          qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
          qc.invalidateQueries({ queryKey: keys.people(ws) }),
        ]
      : []),
  ]);
}

/** Modelos recorrentes, arquivados inclusive, com as somas mensais dos ativos (BE-090). */
export function useRecurringList() {
  const ws = useWs();
  return useQuery({
    queryKey: [...keys.recurring(ws), 'all'],
    queryFn: ({ signal }) =>
      api.get<RecurringTemplateList>(`${wsPath(ws)}/recurring-templates`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== '',
  });
}

/** `POST {ws}/recurring-templates` (BE-091). */
export function useCreateRecurring() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (body: CreateRecurringBody) =>
      api.post<CreatedRecurringTemplate>(`${wsPath(ws)}/recurring-templates`, body),
    onSuccess: (result) => invalidateRecurring(qc, ws, result.generated_transactions),
  });
}

/** `PATCH {ws}/recurring-templates/{id}` (BE-092), também para restaurar (`{ archived: false }`). */
export function useUpdateRecurring() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateRecurringBody }) =>
      api.patch<UpdatedRecurringTemplate>(templatePath(ws, id), body),
    onSuccess: (result) =>
      invalidateRecurring(
        qc,
        ws,
        result.updated_transactions + result.generated_transactions + result.removed_transactions,
      ),
  });
}

/** `DELETE {ws}/recurring-templates/{id}` (BE-093): arquiva; os lançamentos gerados ficam. */
export function useArchiveRecurring() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(templatePath(ws, id)),
    onSuccess: () => invalidateRecurring(qc, ws, 0),
  });
}
