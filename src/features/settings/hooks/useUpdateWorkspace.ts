import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { UpdateWorkspaceBody } from '@/features/workspace/schemas';
import type { components } from '@/api/types';

type WorkspaceUpdated = components['schemas']['WorkspaceMembership'];

/**
 * `PATCH {ws}` (BE-022), papel `owner`. O corpo leva só `name`: `currency` não é editável no MVP
 * e o backend responde `400` se vier. No sucesso invalida `keys.workspace(ws)` e `keys.me` (a
 * lista de workspaces do `/v1/me` traz o nome).
 */
export function useUpdateWorkspace() {
  const queryClient = useQueryClient();
  const session = useSession();
  const ws = session.workspaceId;
  return useMutation({
    mutationFn: ({ name }: UpdateWorkspaceBody) =>
      api.patch<WorkspaceUpdated>(wsPath(ws!), { name } satisfies UpdateWorkspaceBody),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.workspace(ws ?? ''), exact: true }),
        queryClient.invalidateQueries({ queryKey: keys.me }),
        queryClient.invalidateQueries({ queryKey: keys.workspaces }),
        // O cabeçalho mostra o nome (FE-140). Sem resposta, ele se acerta na próxima abertura.
        session.reloadWorkspaces().catch(() => undefined),
      ]),
  });
}
