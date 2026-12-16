import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { Account } from './types';

/** Contas ativas (BE-030), na ordem do servidor (`sort_order`). */
export function useAccounts() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.accounts(ws ?? ''),
    queryFn: ({ signal }) => api.get<{ items: Account[] }>(`${wsPath(ws!)}/accounts`, { signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}
