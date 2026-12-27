import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { components } from '@/api/types';
import { useSession } from '@/features/auth/session';
import type { MeWorkspace } from '@/features/auth/types';
import { wsPath } from '@/features/workspace/api';

export type DueItems = components['schemas']['DueItems'];

/** O que venceu ou vence hoje, em todos os ciclos não fechados do espaço (BE-202). */
const dueItemsQuery = (ws: string) =>
  queryOptions({
    queryKey: keys.dueItems(ws),
    queryFn: ({ signal }) => api.get<DueItems>(`${wsPath(ws)}/due-items`, { signal }),
  });

export function useDueItems() {
  const { workspaceId: ws } = useSession();
  return useQuery({ ...dueItemsQuery(ws ?? ''), enabled: ws !== null });
}

export interface WorkspaceDue {
  workspace: MeWorkspace;
  /** `undefined` enquanto não se sabe. */
  due: DueItems | undefined;
}

/** O que vence em cada espaço ativo da pessoa, porque o lembrete conta todos (M13). */
export function useDueEverywhere({ enabled = true } = {}): WorkspaceDue[] {
  const { workspaces } = useSession();
  const results = useQueries({
    queries: workspaces.map((w) => ({ ...dueItemsQuery(w.id), enabled })),
  });
  return workspaces.map((workspace, i) => ({ workspace, due: results[i]?.data }));
}

/** O número no ícone. O app não refaz a conta. */
export const dueCount = (due: DueItems): number => due.overdue_count + due.today_count;
