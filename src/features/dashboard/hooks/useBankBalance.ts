import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { invalidateCycle, keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import type { CycleSummary } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';

/** `set`: quanto há agora (`null` deixa de usar). `adjust`: soma (positivo) ou tira (negativo). */
export type BankBalanceChange =
  { kind: 'set'; cents: number | null } | { kind: 'adjust'; cents: number };

/**
 * Muda o saldo no banco do ciclo atual (BE-194). O resumo que a API devolve já entra na tela; o resto do
 * ciclo é invalidado, porque o projetado aparece também nos gráficos e na lista de ciclos.
 */
export function useChangeBankBalance(cycleId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const path = `${wsPath(ws ?? '')}/cycles/${encodeURIComponent(cycleId)}/bank-balance`;
  return useMutation({
    mutationFn: async (change: BankBalanceChange): Promise<CycleSummary | null> => {
      if (change.kind === 'adjust') {
        return api.post<CycleSummary>(`${path}/adjust`, { amount_cents: change.cents });
      }
      if (change.cents !== null) {
        return api.put<CycleSummary>(path, { balance_cents: change.cents });
      }
      await api.delete<void>(path);
      return null;
    },
    onSuccess: async (summary) => {
      if (summary) {
        await qc.cancelQueries({ queryKey: keys.summary(ws!, cycleId) });
        qc.setQueryData(keys.summary(ws!, cycleId), summary);
      }
      await invalidateCycle(qc, ws!, cycleId);
    },
  });
}

/** O aviso do que mudou, com "Desfazer". `before`: o saldo de antes, `null` se não havia. */
export function useBankBalanceToast(cycleId: string) {
  const { mutate } = useChangeBankBalance(cycleId);
  return (change: BankBalanceChange, before: number | null) => {
    // Desfazer um ajuste é o ajuste contrário: não apaga o que mudou no meio-tempo.
    const undo: BankBalanceChange =
      change.kind === 'adjust'
        ? { kind: 'adjust', cents: -change.cents }
        : { kind: 'set', cents: before };
    const value = formatMoney(Math.abs(change.cents ?? 0));
    const message =
      change.kind === 'adjust'
        ? t(change.cents < 0 ? 'dashboard.bank.taken' : 'dashboard.bank.added', { value })
        : change.cents === null
          ? t('dashboard.bank.removed')
          : t('dashboard.bank.saved', { value: formatMoney(change.cents) });
    toast.success(message, {
      onUndo: () => mutate(undo, { onError: (error) => toast.error(errorMessage(error)) }),
    });
  };
}
