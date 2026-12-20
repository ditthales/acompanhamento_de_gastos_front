import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { CycleSuggestion } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Em que ciclo cai o lançamento (BE-051), pela data e pela conta, 300 ms depois da última
 * mudança. A chave fica abaixo de `keys.cycles`, então criar um ciclo refaz a sugestão.
 */
export function useCycleSuggestion(date: string, accountId: string | null) {
  const { workspaceId: ws } = useSession();
  // Debounce de um texto (não de um objeto novo a cada render).
  const [key] = useDebouncedValue(`${date}|${accountId ?? ''}`, 300);
  const [debouncedDate = '', debouncedAccount = ''] = key.split('|');
  const params = { date: debouncedDate, accountId: debouncedAccount || null };
  const valid = ISO_DATE.test(params.date);
  return useQuery({
    queryKey: [...keys.cycles(ws ?? ''), 'suggest', params] as const,
    queryFn: ({ signal }) =>
      api.get<CycleSuggestion>(`${wsPath(ws!)}/cycles/suggest`, {
        query: { date: params.date, account_id: params.accountId ?? undefined },
        signal,
      }),
    enabled: ws !== null && valid,
    placeholderData: keepPreviousData,
  });
}
