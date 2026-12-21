import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { CyclePeopleBalances } from '@/features/settlements/types';
import { wsPath } from '@/features/workspace/api';

/** Uma pessoa no painel do ciclo: o saldo dela no ciclo e o que ficou de antes. */
export type CyclePersonBalance = CyclePeopleBalances['items'][number];

/**
 * Quanto cada pessoa deve no ciclo (BE-104), só quem tem movimento ou saldo anterior. A chave
 * entra abaixo de `keys.cycle`; `invalidateCycle` refaz também a dos outros ciclos, porque o saldo
 * anterior soma os ciclos mais antigos.
 */
export function useCyclePeopleBalances(cycleId: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.peopleBalances(ws ?? '', cycleId),
    queryFn: ({ signal }) =>
      api.get<CyclePeopleBalances>(
        `${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/people-balances`,
        { signal },
      ),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}
