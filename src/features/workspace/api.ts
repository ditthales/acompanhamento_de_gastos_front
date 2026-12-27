import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { components } from '@/api/types';
import { useSession } from '@/features/auth/session';
import type { MeWorkspace, SessionUser } from '@/features/auth/types';
import { fetchAllWorkspaces, forgetDeviceWorkspace } from '@/features/auth/workspace-choice';
import type { CreateWorkspaceBody } from './schemas';

/** `GET {ws}` (BE-021), gerado do `openapi.json` (#43). */
export type WorkspaceDetail = components['schemas']['WorkspaceDetail'];

/** Caminho base das rotas do workspace: `/v1/workspaces/{ws}`. */
export const wsPath = (ws: string) => `/v1/workspaces/${encodeURIComponent(ws)}`;

/** Workspace da sessão. Também serve de fonte do `open_cycle_id`. */
export function useWorkspace() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.workspace(ws ?? ''),
    queryFn: ({ signal }) => api.get<WorkspaceDetail>(wsPath(ws!), { signal }),
    enabled: ws !== null,
  });
}

/** Todos os espaços da pessoa, com os arquivados (BE-180). */
export const useWorkspaces = () =>
  useQuery({ queryKey: keys.workspaces, queryFn: ({ signal }) => fetchAllWorkspaces(signal) });

/** Confere os espaços da sessão e invalida as listas. Devolve o que houve com o espaço aberto. */
function useRefreshWorkspaces() {
  const queryClient = useQueryClient();
  const session = useSession();
  return async (changed?: string) => {
    const result = await session.reloadWorkspaces();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.workspaces }),
      queryClient.invalidateQueries({ queryKey: keys.me }),
      ...(changed ? [queryClient.invalidateQueries({ queryKey: keys.workspace(changed) })] : []),
    ]);
    return result;
  };
}

/** `POST /v1/workspaces` (BE-180): nasce com a pessoa "eu" e as categorias padrão. */
export function useCreateWorkspace() {
  const refresh = useRefreshWorkspaces();
  return useMutation({
    mutationFn: async ({ name }: CreateWorkspaceBody) => {
      const created = await api.post<MeWorkspace>('/v1/workspaces', { name });
      await refresh();
      return created;
    },
  });
}

/** `DELETE {ws}` (BE-180): arquiva. Devolve o que houve com o espaço aberto. */
export function useArchiveWorkspace() {
  const refresh = useRefreshWorkspaces();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete<void>(wsPath(id));
      return refresh(id);
    },
  });
}

/** `PATCH {ws}` com `{ archived: false }` (BE-180). */
export function useRestoreWorkspace() {
  const refresh = useRefreshWorkspaces();
  return useMutation({
    mutationFn: async (id: string) => {
      const restored = await api.patch<MeWorkspace>(wsPath(id), { archived: false });
      await refresh(id);
      return restored;
    },
  });
}

/** `PATCH /v1/me` com o espaço padrão (BE-180): o que abre num aparelho novo. */
export function useSetDefaultWorkspace() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: (id: string) => api.patch<SessionUser>('/v1/me', { default_workspace_id: id }),
    onSuccess: async () => {
      if (user) forgetDeviceWorkspace(user.id);
      await queryClient.invalidateQueries({ queryKey: keys.me });
    },
  });
}

/**
 * Um ciclo que não é do espaço aberto pode ser de outro espaço da pessoa: um link salvo, ou o voltar do
 * navegador depois de trocar (FE-140). Pergunta aos outros, e o que responder é o dono do ciclo.
 */
export function useCycleElsewhere(cycleId: string | undefined, enabled: boolean) {
  const { workspaces, workspaceId } = useSession();
  const others = enabled && cycleId ? workspaces.filter((w) => w.id !== workspaceId) : [];
  return useQueries({
    queries: others.map((w) => ({
      queryKey: keys.cycle(w.id, cycleId ?? ''),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.get<components['schemas']['CycleDetail']>(
          `${wsPath(w.id)}/cycles/${encodeURIComponent(cycleId ?? '')}`,
          { signal },
        ),
    })),
    combine: (results) => {
      const index = results.findIndex((r) => r.data !== undefined);
      return {
        workspace: others[index] ?? null,
        label: results[index]?.data?.label ?? null,
        isPending: index === -1 && results.some((r) => r.isPending),
      };
    },
  });
}
