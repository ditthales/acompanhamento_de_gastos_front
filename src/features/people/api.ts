import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { Person } from './types';

/** Pessoas ativas (BE-023), com `balance_cents`. */
export function usePeople() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.people(ws ?? ''),
    queryFn: ({ signal }) => api.get<{ items: Person[] }>(`${wsPath(ws!)}/people`, { signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}
