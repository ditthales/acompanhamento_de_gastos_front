import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useToday } from '@/features/auth/hooks/useToday';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { daysBetween } from '@/lib/dates';
import type { Renewal, RenewalList } from '../types';

export interface UpcomingRenewal extends Renewal {
  /** Dias até renovar: 0 é hoje. */
  days: number;
}

/**
 * As despesas não mensais perto de renovar (BE-223). A API decide quando cada uma começa a aparecer; aqui só se
 * conta quantos dias faltam, para o número andar mesmo com o app aberto ou sem conexão.
 */
export function useRenewals({ enabled = true } = {}): UpcomingRenewal[] {
  const { workspaceId: ws } = useSession();
  const today = useToday();
  const { data } = useQuery({
    queryKey: keys.renewals(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<RenewalList>(`${wsPath(ws ?? '')}/recurring-templates/renewals`, { signal }),
    enabled: enabled && ws !== null,
  });
  return (data?.items ?? [])
    .map((item) => ({ ...item, days: daysBetween(today, item.renews_on) }))
    .filter((item) => item.days >= 0);
}

/** "Renova hoje", "Renova amanhã", "Renova em 12 dias". */
export const renewsInText = (days: number) =>
  days === 0
    ? t('recurring.renews.today')
    : days === 1
      ? t('recurring.renews.tomorrow')
      : t('recurring.renews.days', { count: days });
