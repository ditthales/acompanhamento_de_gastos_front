import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useSession } from '@/features/auth/session';
import { useCategoryList } from '@/features/categories/hooks/useCategories';
import { useAllCycles } from '@/features/cycles/api';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { wsPath } from '@/features/workspace/api';
import { invalidAuditPeriod, toAuditQuery, type AuditFilters } from './lib/audit-filters';
import type { Names } from './lib/describe-change';
import type { AuditLog } from './types';

/**
 * Histórico de alterações (BE-170), do mais novo para o mais antigo. Só o dono lê. `staleTime: 0`
 * porque qualquer escrita do app muda a resposta: abrir a tela busca de novo, em vez de cada mutação
 * ter que invalidar.
 */
export function useAuditLog(filters: AuditFilters) {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: keys.auditLog(ws ?? '', filters),
    queryFn: ({ pageParam, signal }) =>
      api.get<AuditLog>(`${wsPath(ws!)}/audit-log`, {
        query: { ...toAuditQuery(filters), cursor: pageParam ?? undefined },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 0,
    // Alternar de app em seguida não busca tudo a cada volta (FE-152).
    refetchOnWindowFocus: ({ state }) => Date.now() - state.dataUpdatedAt > 30_000,
    enabled: ws !== null && !invalidAuditPeriod(filters),
  });
}

/**
 * Os nomes dos cadastros, arquivados inclusive, para o texto não mostrar id. `ready` espera todos:
 * um que falha não segura a tela, e o texto diz "uma conta" no lugar do nome.
 */
export function useRegisterNames(): { names: Names; ready: boolean } {
  const people = usePeopleList();
  const accounts = useAccountList();
  const categories = useCategoryList();
  const cycles = useAllCycles();
  const rules = useSplitRuleList();
  const find =
    (items: readonly { id: string; name: string }[] | undefined) =>
    (id: string): string | undefined =>
      items?.find((item) => item.id === id)?.name;
  return {
    names: {
      person: find(people.data),
      account: find(accounts.data),
      category: find(categories.data),
      rule: find(rules.data),
      cycle: (id) => cycles.data?.find((c) => c.id === id)?.label,
    },
    ready: [people, accounts, categories, cycles, rules].every((query) => !query.isPending),
  };
}
