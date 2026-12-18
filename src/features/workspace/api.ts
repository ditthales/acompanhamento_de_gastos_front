import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { components } from '@/api/types';
import { useSession } from '@/features/auth/session';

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
