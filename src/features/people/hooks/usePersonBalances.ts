import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { PersonBalances } from '@/features/settlements/types';
import { wsPath } from '@/features/workspace/api';

const balancesPath = (ws: string, id: string) =>
  `${wsPath(ws)}/people/${encodeURIComponent(id)}/balances`;

/**
 * Extrato da pessoa (BE-103): o saldo total e o de cada ciclo. Sem `includeZero`, ciclos zerados
 * ficam de fora (o total não muda). Trocar o alternador mantém a lista anterior na tela.
 */
export function usePersonBalances(
  id: string | undefined,
  { includeZero = false }: { includeZero?: boolean } = {},
) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: [...keys.personBalances(ws ?? '', id ?? ''), { include_zero: includeZero }] as const,
    queryFn: ({ signal }) =>
      api.get<PersonBalances>(balancesPath(ws!, id!), {
        query: includeZero ? { include_zero: true } : undefined,
        signal,
      }),
    enabled: ws !== null && !!id,
    // Só entre os dois modos da mesma pessoa: outra pessoa começa do esqueleto.
    placeholderData: (previous, query) => (query?.queryKey[3] === id ? previous : undefined),
  });
}

/** As partes e os acertos da pessoa num ciclo (`?cycle_id=`, BE-103), ao expandir o ciclo. */
export function usePersonCycleDetail(id: string, cycleId: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: [...keys.personBalances(ws ?? '', id), { cycle_id: cycleId }] as const,
    queryFn: ({ signal }) =>
      api.get<PersonBalances>(balancesPath(ws!, id), { query: { cycle_id: cycleId }, signal }),
    enabled: ws !== null,
    select: (data) => data.detail,
  });
}
