import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateSettlementBody } from '../schemas';
import type { CreatedSettlement } from '../types';

/**
 * `POST {ws}/settlements` (BE-101). Invalida o ciclo do acerto (resumo, checklist, saldos por
 * pessoa) e as pessoas (lista e extratos, pelo prefixo).
 */
export function useCreateSettlement() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSettlementBody) =>
      api.post<CreatedSettlement>(`${wsPath(ws!)}/settlements`, body),
    onSuccess: (_, { cycle_id }) =>
      Promise.all([
        invalidateCycle(qc, ws!, cycle_id),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}
