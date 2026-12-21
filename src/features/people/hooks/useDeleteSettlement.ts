import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { Settlement } from '@/features/settlements/types';
import { wsPath } from '@/features/workspace/api';

/**
 * `DELETE {ws}/settlements/{id}` (BE-102): o valor volta para o saldo da pessoa. Invalida o ciclo
 * do acerto (resumo, checklist, saldos por pessoa) e as pessoas (lista e extratos, pelo prefixo).
 */
export function useDeleteSettlement() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: Pick<Settlement, 'id' | 'cycle_id'>) =>
      api.delete<void>(`${wsPath(ws!)}/settlements/${encodeURIComponent(id)}`),
    onSuccess: (_, { cycle_id }) =>
      Promise.all([
        invalidateCycle(qc, ws!, cycle_id),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}
