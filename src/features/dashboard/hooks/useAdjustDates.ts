import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { Statement } from '@/features/cycles/types';
import type { Transaction } from '@/features/transactions/types';
import { wsPath } from '@/features/workspace/api';
import type { SettleableItem } from './useChecklist';

/** Datas novas ou, com `custom_dates: false`, a volta às do cadastro. */
export type AdjustDatesBody =
  { closing_date?: string; due_date?: string } | { custom_dates: false };

/**
 * Ajusta a data de um item do checklist só neste ciclo (FE-119): fatura → `PATCH statements/{id}`
 * (BE-157); conta, salário ou empréstimo → `PATCH transactions/{id}` (BE-158). Invalida os ciclos
 * (checklist, faturas e a sugestão de ciclo, que usa o fechamento) e os lançamentos.
 */
export function useAdjustDates() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ item, body }: { item: SettleableItem; body: AdjustDatesBody }) =>
      api.patch<Statement | Transaction>(
        `${wsPath(ws!)}/${item.item_kind === 'statement' ? 'statements' : 'transactions'}/${encodeURIComponent(item.item_id)}`,
        body,
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.cycles(ws!) }),
        qc.invalidateQueries({ queryKey: ['ws', ws!, 'transactions'] }),
      ]),
  });
}
