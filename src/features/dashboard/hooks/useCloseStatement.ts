import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { CloseStatementBody, Statement, StatementClosePreview } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';

const closePath = (ws: string, id: string) =>
  `${wsPath(ws)}/statements/${encodeURIComponent(id)}/close`;

/**
 * O que mudaria ao fechar a fatura em `closedOn` (BE-197). Ao trocar a data, a prévia anterior fica na
 * tela até a nova chegar. Data recusada (`400`): o erro é o motivo, para mostrar no campo.
 */
export function useClosePreview(statement: { id: string }, cycleId: string, closedOn: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.closePreview(ws ?? '', cycleId, statement.id, closedOn),
    queryFn: ({ signal }) =>
      api.get<StatementClosePreview>(`${closePath(ws!, statement.id)}-preview`, {
        query: { closed_on: closedOn },
        signal,
      }),
    enabled: ws !== null && closedOn !== '',
    placeholderData: keepPreviousData,
  });
}

/**
 * Fecha a fatura com a data e o valor reais, ou a reabre com `body: null` (BE-197). Invalida todos os
 * ciclos e os lançamentos, porque as compras podem mudar de fatura.
 */
export function useCloseStatement() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CloseStatementBody | null }) =>
      body
        ? api.post<Statement>(closePath(ws!, id), body)
        : api.delete<Statement>(closePath(ws!, id)),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.cycles(ws!) }),
        qc.invalidateQueries({ queryKey: ['ws', ws!, 'transactions'] }),
      ]),
  });
}
