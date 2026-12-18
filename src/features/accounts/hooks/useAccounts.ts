import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { InstallmentPlan } from '@/features/installments/types';
import type { RecurringTemplate } from '@/features/recurring/types';
import { wsPath } from '@/features/workspace/api';
import { applySortOrder, type SortOrderChange } from '../order';
import type { CreateAccountBody, UpdateAccountBody } from '../schemas';
import type { Account } from '../types';

type AccountList = { items: Account[] };

function useWs(): string {
  const { workspaceId } = useSession();
  return workspaceId ?? '';
}

/**
 * Toda escrita invalida as contas (a tela e os seletores, pelo prefixo) e o `GET {ws}`, que conta
 * as contas ativas (`accounts_count`).
 */
const invalidateAccounts = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.accounts(ws) }),
    qc.invalidateQueries({ queryKey: keys.workspace(ws), exact: true }),
  ]);

/** Contas do workspace, arquivadas inclusive (BE-030 com `include_archived=true`). */
export function useAccountList() {
  const ws = useWs();
  return useQuery({
    queryKey: keys.accountsAll(ws),
    queryFn: ({ signal }) =>
      api.get<AccountList>(`${wsPath(ws)}/accounts`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== '',
    select: (data) => data.items,
  });
}

/**
 * `POST {ws}/accounts` (BE-031). Cartão novo ganha fatura nos ciclos abertos e planejados, então
 * também invalida `cycles` (checklist do ciclo).
 */
export function useCreateAccount() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (body: CreateAccountBody) => api.post<Account>(`${wsPath(ws)}/accounts`, body),
    onSuccess: async (account) => {
      const jobs: Promise<unknown>[] = [invalidateAccounts(qc, ws)];
      if (account.kind === 'credit_card') {
        jobs.push(qc.invalidateQueries({ queryKey: keys.cycles(ws) }));
      }
      await Promise.all(jobs);
    },
  });
}

/**
 * `PATCH {ws}/accounts/{id}` (BE-033), também para restaurar (`{ archived: false }`). Mudar tipo
 * ou dias de um cartão mexe nas faturas dos ciclos não fechados: invalida `cycles` também.
 */
export function useUpdateAccount() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAccountBody }) =>
      api.patch<Account>(`${wsPath(ws)}/accounts/${encodeURIComponent(id)}`, body),
    onSuccess: async (_account, { body }) => {
      const jobs: Promise<unknown>[] = [invalidateAccounts(qc, ws)];
      if (
        body.kind !== undefined ||
        body.closing_day !== undefined ||
        body.due_day !== undefined ||
        body.archived !== undefined
      ) {
        jobs.push(qc.invalidateQueries({ queryKey: keys.cycles(ws) }));
      }
      await Promise.all(jobs);
    },
  });
}

/** `DELETE {ws}/accounts/{id}` (BE-034): arquiva. Apaga faturas vazias de ciclos planejados. */
export function useArchiveAccount() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<void>(`${wsPath(ws)}/accounts/${encodeURIComponent(id)}`),
    onSuccess: () =>
      Promise.all([
        invalidateAccounts(qc, ws),
        qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
      ]),
  });
}

/**
 * Reordenar: um `PATCH { sort_order }` por conta afetada (não há reordenação em lote). A lista
 * muda na hora (otimista) e volta como estava se algum falhar.
 */
export function useReorderAccounts() {
  const qc = useQueryClient();
  const ws = useWs();
  const key = keys.accountsAll(ws);
  return useMutation({
    mutationFn: (changes: SortOrderChange[]) =>
      Promise.all(
        changes.map((c) =>
          api.patch<Account>(`${wsPath(ws)}/accounts/${encodeURIComponent(c.id)}`, {
            sort_order: c.sort_order,
          }),
        ),
      ),
    onMutate: async (changes) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<AccountList>(key);
      if (previous) {
        qc.setQueryData<AccountList>(key, { items: applySortOrder(previous.items, changes) });
      }
      return { previous };
    },
    onError: (_error, _changes, context) => {
      if (context?.previous) qc.setQueryData(key, context.previous);
    },
    onSettled: () => invalidateAccounts(qc, ws),
  });
}

/**
 * Parcelamentos (BE-080, todos os estados) e recorrentes (BE-090): só para dar nome ao que impede
 * arquivar uma conta, buscados quando a recusa acontece.
 */
export function useBlockerNames(
  ws: string,
  { plans, recurring }: { plans: boolean; recurring: boolean },
) {
  const filters = { state: 'all' };
  const planNames = useQuery({
    queryKey: keys.plans(ws, filters),
    queryFn: ({ signal }) =>
      api.get<{ items: InstallmentPlan[] }>(`${wsPath(ws)}/installment-plans`, {
        query: filters,
        signal,
      }),
    enabled: plans && ws !== '',
    select: (data) => new Map(data.items.map((p) => [p.id, p.description])),
  });
  const recurringNames = useQuery({
    queryKey: keys.recurring(ws),
    queryFn: ({ signal }) =>
      api.get<{ items: RecurringTemplate[] }>(`${wsPath(ws)}/recurring-templates`, { signal }),
    enabled: recurring && ws !== '',
    select: (data) => new Map(data.items.map((r) => [r.id, r.description])),
  });
  return { planNames, recurringNames };
}
