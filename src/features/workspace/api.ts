import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { Role } from '@/features/auth/types';
import { useSession } from '@/features/auth/session';

/**
 * `GET {ws}` (BE-021). Escrito à mão porque o `openapi.json` ainda não tem a rota; trocar pelo
 * tipo gerado quando o backend publicar.
 */
export interface WorkspaceDetail {
  id: string;
  name: string;
  currency: string;
  role: Role;
  created_at: string;
  accounts_count: number;
  people_count: number;
  cycles_count: number;
  /** Ciclo `open` (o atual), ou `null` quando não há. */
  open_cycle_id: string | null;
}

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
