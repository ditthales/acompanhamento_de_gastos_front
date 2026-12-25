import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { invalidatePlans } from './invalidate';

/**
 * `DELETE {ws}/installment-plans/{id}` (BE-178): o plano e todas as parcelas somem, sem desfazer. O
 * detalhe só é marcado como velho: buscá-lo de novo daria 404 com a tela ainda aberta.
 */
export function useDeletePlan(id: string) {
  const qc = useQueryClient();
  const { workspaceId } = useSession();
  const ws = workspaceId ?? '';
  const detail = keys.plan(ws, id);
  return useMutation({
    mutationFn: () => api.delete<void>(`${wsPath(ws)}/installment-plans/${encodeURIComponent(id)}`),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: detail, refetchType: 'none' }),
        invalidatePlans(qc, ws, { except: id }),
      ]),
  });
}
