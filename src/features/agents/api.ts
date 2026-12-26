import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import { config } from '@/config';
import { useCan } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateAgentGrantBody } from './schemas';
import type { AgentGrantList, CreatedAgentGrant } from './types';

/** Endereço do servidor MCP de um espaço (BE-163), completo mesmo com a API na mesma origem. */
export const agentServerUrl = (ws: string) =>
  new URL(`${config.apiUrl}/mcp/workspaces/${encodeURIComponent(ws)}`, window.location.origin).href;

/** Acessos de agentes (BE-162): os meus; para o dono do espaço, os de todos. `viewer` não lê. */
export function useAgentGrants() {
  const { workspaceId: ws } = useSession();
  const canList = useCan('editor');
  return useQuery({
    queryKey: keys.agentGrants(ws ?? ''),
    queryFn: ({ signal }) => api.get<AgentGrantList>(`${wsPath(ws!)}/agent-grants`, { signal }),
    enabled: ws !== null && canList,
    select: (data) => data.items,
  });
}

/**
 * `POST {ws}/agent-grants` (BE-162). A resposta traz o token, que não pode ficar guardado: `gcTime: 0`
 * tira a mutação da memória assim que o diálogo fecha, e nada dela vai para o cache da lista.
 */
export function useCreateAgentGrant() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body: CreateAgentGrantBody) =>
      api.post<CreatedAgentGrant>(`${wsPath(ws!)}/agent-grants`, body),
    // Sem esperar: o token já pode aparecer.
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.agentGrants(ws!) }),
  });
}

/** `DELETE {ws}/agent-grants/{id}` (BE-162). Já revogado (`404`) dá no mesmo: sai da lista. */
export function useRevokeAgentGrant() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api.delete<void>(`${wsPath(ws!)}/agent-grants/${encodeURIComponent(id)}`);
      } catch (error) {
        if (!isApiError(error) || error.code !== 'NOT_FOUND') throw error;
      }
    },
    onSuccess: async (_, id) => {
      const queryKey = keys.agentGrants(ws!);
      // Uma busca que saiu antes traria o acesso de volta.
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<AgentGrantList>(queryKey, (list) =>
        list ? { ...list, items: list.items.filter((g) => g.id !== id) } : list,
      );
      void qc.invalidateQueries({ queryKey });
    },
  });
}
