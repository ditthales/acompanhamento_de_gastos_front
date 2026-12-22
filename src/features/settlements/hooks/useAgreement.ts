import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { PutAgreementBody } from '../schemas';
import type { Agreement } from '../types';

export interface AgreementChange {
  cycleId: string;
  personId: string;
  /** `null` remove o combinado: volta a contar o saldo inteiro. */
  amountCents: number | null;
}

/**
 * Valor combinado com a pessoa no ciclo (BE-114): `PUT` cria ou troca, `DELETE` remove. O que passa
 * do combinado é previsto no ciclo seguinte, que o `invalidateCycle` também refaz; o extrato da
 * pessoa mostra o combinado, então `keys.people` entra junto.
 */
export function useAgreement() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ cycleId, personId, amountCents }: AgreementChange) => {
      const path = `${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/people/${encodeURIComponent(personId)}/agreement`;
      if (amountCents === null) await api.delete(path);
      else await api.put<Agreement>(path, { amount_cents: amountCents } satisfies PutAgreementBody);
    },
    onSuccess: (_, { cycleId }) =>
      Promise.all([
        invalidateCycle(qc, ws!, cycleId),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}
