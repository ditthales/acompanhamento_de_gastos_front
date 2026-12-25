import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { PersonBalances } from '@/features/settlements/types';
import { wsPath } from '@/features/workspace/api';

const balancesPath = (ws: string, id: string) =>
  `${wsPath(ws)}/people/${encodeURIComponent(id)}/balances`;

/** Lista de ciclos do extrato: a mesma leitura (e o mesmo cache) na tela e no PDF (FE-137). */
export const personBalancesQuery = (ws: string, id: string, includeZero: boolean) =>
  queryOptions({
    queryKey: [...keys.personBalances(ws, id), { include_zero: includeZero }] as const,
    queryFn: ({ signal }) =>
      api.get<PersonBalances>(balancesPath(ws, id), {
        query: includeZero ? { include_zero: true } : undefined,
        signal,
      }),
  });

/** Os itens de um ciclo do extrato, em `detail`. */
export const personCycleDetailQuery = (ws: string, id: string, cycleId: string) =>
  queryOptions({
    queryKey: [...keys.personBalances(ws, id), { cycle_id: cycleId }] as const,
    queryFn: ({ signal }) =>
      api.get<PersonBalances>(balancesPath(ws, id), { query: { cycle_id: cycleId }, signal }),
  });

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
    ...personBalancesQuery(ws ?? '', id ?? '', includeZero),
    enabled: ws !== null && !!id,
    // Só entre os dois modos da mesma pessoa: outra pessoa começa do esqueleto.
    placeholderData: (previous, query) => (query?.queryKey[3] === id ? previous : undefined),
  });
}

/** As partes e os acertos da pessoa num ciclo (`?cycle_id=`, BE-103), ao expandir o ciclo. */
export function usePersonCycleDetail(id: string, cycleId: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    ...personCycleDetailQuery(ws ?? '', id, cycleId),
    enabled: ws !== null,
    select: (data) => data.detail,
  });
}
