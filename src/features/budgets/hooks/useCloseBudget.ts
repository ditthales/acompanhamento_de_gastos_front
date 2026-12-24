import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { invalidateBudgets } from '../api';
import type { CycleBudgets } from '../types';

interface CloseVariables {
  categoryId: string;
  name: string;
  /** `true` fecha, e só o gasto conta no ciclo; `false` reabre. */
  closed: boolean;
}

/**
 * Fecha ou reabre um orçamento só neste ciclo (BE-167), com aviso e "Desfazer". Muda o resumo, o
 * checklist e o gráfico, além da lista de orçamentos.
 */
export function useCloseBudget(cycleId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ categoryId, closed }: CloseVariables) =>
      api.post<CycleBudgets>(
        `${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/budgets/${encodeURIComponent(categoryId)}/${closed ? 'close' : 'reopen'}`,
      ),
    onSuccess: (data) => {
      qc.setQueryData(keys.cycleBudgets(ws!, cycleId), data);
      return invalidateBudgets(qc, ws!);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const setClosed = (variables: CloseVariables) =>
    mutation.mutate(variables, {
      onSuccess: () =>
        toast.success(
          t(
            variables.closed ? 'dashboard.budgets.closedToast' : 'dashboard.budgets.reopenedToast',
            { name: variables.name },
          ),
          { onUndo: () => mutation.mutate({ ...variables, closed: !variables.closed }) },
        ),
    });
  return { setClosed, isPending: mutation.isPending };
}
