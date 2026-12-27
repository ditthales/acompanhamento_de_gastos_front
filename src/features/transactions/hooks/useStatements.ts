import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { StatementList } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';

/** Faturas dos cartões no ciclo (BE-061), para o cabeçalho de cada cartão na lista. */
export function useCycleStatements(cycleId: string, { enabled = true } = {}) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.statements(ws ?? '', cycleId),
    queryFn: ({ signal }) =>
      api.get<StatementList>(`${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/statements`, {
        signal,
      }),
    enabled: ws !== null && enabled,
    select: (data) => data.items,
  });
}
