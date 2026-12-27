import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { useWorkspace } from '@/features/workspace/api';
import type { DebtDetail, DebtList } from '../types';

const debtPath = (personId: string) => `/v1/debts/${encodeURIComponent(personId)}`;

/** `GET /v1/debts` (BE-183): uma conta por espaço em que aceitei um convite ligado ao meu cadastro. */
export function useDebts() {
  const signedIn = useSession().user !== null;
  return useQuery({
    queryKey: keys.debts,
    queryFn: ({ signal }) => api.get<DebtList>('/v1/debts', { signal }),
    select: (data) => data.items,
    enabled: signedIn,
  });
}

/** Perdi o acesso: a lista, que ainda mostra esta conta, também está velha. */
function forgetLostDebt(queryClient: QueryClient, error: unknown): never {
  if (isApiError(error) && error.status === 404) {
    void queryClient.invalidateQueries({ queryKey: keys.debts, exact: true });
  }
  throw error;
}

/** `GET /v1/debts/{personId}` (BE-183): o saldo e os ciclos. */
export function useDebt(personId: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: keys.debt(personId),
    queryFn: ({ signal }) =>
      api
        .get<DebtDetail>(debtPath(personId), { signal })
        .catch((error: unknown) => forgetLostDebt(queryClient, error)),
  });
}

/** O que compõe um ciclo (`?cycle_id=`), ao abri-lo. */
export function useDebtItems(personId: string, cycleId: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...keys.debt(personId), cycleId],
    queryFn: ({ signal }) =>
      api
        .get<DebtDetail>(debtPath(personId), { query: { cycle_id: cycleId }, signal })
        .catch((error: unknown) => forgetLostDebt(queryClient, error)),
    select: (data) => data.items ?? [],
  });
}

/**
 * A pessoa só usa o app para ver o que deve (D-039): tem conta com alguém, e o espaço próprio, criado
 * no cadastro, continua vazio. Ele fica escondido até ela querer usar. `undefined`: ainda não se sabe.
 */
export function useDebtsOnly(): boolean | undefined {
  const { workspaces, role, archived } = useSession();
  const workspace = useWorkspace();
  const debts = useDebts();
  if (workspaces.length !== 1 || role !== 'owner' || archived || workspace.isLoadingError)
    return false;
  if (!workspace.data) return undefined;
  const { accounts_count, people_count, cycles_count } = workspace.data;
  if (accounts_count + people_count + cycles_count > 0) return false;
  // Sem resposta, vale o app inteiro.
  if (debts.isLoadingError) return false;
  return debts.data && debts.data.length > 0;
}
