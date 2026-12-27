import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import { invalidateCycle, keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { isSavingEnabled } from '@/features/offline/storage';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { discard, isNoAnswer, put, type OutboxItem } from '../lib/outbox';
import { post } from '../lib/outbox-sync';
import type { CreateTransactionBody } from '../schemas';
import type { Transaction } from '../types';

/**
 * Invalida o ciclo do lançamento (resumo, checklist, gráficos, faturas e listas) e as pessoas (saldos).
 */
export const invalidateTransaction = (qc: QueryClient, ws: string, cycleId: string) =>
  Promise.all([
    invalidateCycle(qc, ws, cycleId),
    qc.invalidateQueries({ queryKey: keys.people(ws) }),
  ]);

/** `queued`: ficou no aparelho, e vai sozinho quando a conexão voltar. */
export type Saved = 'sent' | 'queued';

export interface CreateTransactionInput {
  body: CreateTransactionBody & { id: string };
  /** O item da fila que está sendo corrigido (FE-157). */
  queued?: OutboxItem;
}

/**
 * `POST {ws}/transactions` (BE-071). No app instalado, sem resposta do servidor, o lançamento vai para a
 * fila (FE-157); no navegador, a falha aparece no formulário. Uma recusa (`4xx`) sempre aparece nele.
 */
export function useCreateTransaction() {
  const { workspaceId: ws, user, serverDown, unconfirmed } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, queued }: CreateTransactionInput): Promise<Saved> => {
      if (!queued && !isSavingEnabled()) {
        const tx = await api.post<Transaction>(`${wsPath(ws!)}/transactions`, body);
        await invalidateTransaction(qc, ws!, tx.cycle_id);
        return 'sent';
      }
      const item: OutboxItem = {
        id: body.id,
        user_id: user!.id,
        workspace_id: ws!,
        body,
        created_at: queued?.created_at ?? Date.now(),
        status: 'waiting',
        error: null,
        edited: queued !== undefined,
      };
      let failure: unknown = new ApiError({
        status: 0,
        code: 'NETWORK',
        message: t('apiErrors.codes.NETWORK'),
      });
      // Sem sessão renovada, o servidor recusaria: guarda direto.
      if (!serverDown && !unconfirmed) {
        try {
          await post(item, { first: queued === undefined });
          if (queued) await discard(item.id);
          await invalidateTransaction(qc, ws!, body.cycle_id ?? '');
          return 'sent';
        } catch (error) {
          if (!isNoAnswer(error)) throw error;
          failure = error;
        }
      }
      if (!(await put(item))) throw failure;
      return 'queued';
    },
  });
}
