import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import type { ChecklistItem, CycleChecklist } from '@/features/cycles/types';
import { wsPath } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { invalidateGoals, useDeleteGoalMovement } from '../api';
import type { CreateGoalMovementBody } from '../schemas';
import type { CreatedGoalMovement, GoalPlan } from '../types';

/** Motivos de recusa de um aporte ou retirada (BE-125), no diálogo e no checklist. */
export const movementErrors: ErrorMessageOverrides = {
  issues: {
    insufficient_goal_balance: t('goals.errors.withdrawalTooHigh'),
    nothing_to_contribute: t('goals.errors.nothing_to_contribute'),
    archived_reference: t('goals.errors.archived_reference'),
    no_cycle_for_date: t('goals.errors.no_cycle_for_date'),
  },
};

export type ContributionItem = Extract<ChecklistItem, { item_kind: 'goal_contribution' }>;
export type WithdrawalItem = Extract<ChecklistItem, { item_kind: 'goal_withdrawal' }>;

export const isGoalItem = (item: ChecklistItem): item is ContributionItem | WithdrawalItem =>
  item.item_kind === 'goal_contribution' || item.item_kind === 'goal_withdrawal';

const movementsPath = (ws: string, goalId: string) =>
  `${wsPath(ws)}/goals/${encodeURIComponent(goalId)}/movements`;

/** `POST {ws}/goals/{id}/movements` (BE-125): aporte (+) ou retirada (−). */
export function useCreateGoalMovement(goalId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGoalMovementBody) =>
      api.post<CreatedGoalMovement>(movementsPath(ws!, goalId), body),
    onSuccess: () => invalidateGoals(qc, ws!),
  });
}

/**
 * A caixa do checklist (FE-094): aporta o que falta do planejado (`fulfill_plan`), muda na hora e
 * volta se a API recusar. "Desfazer" exclui o aporte criado. Os avisos ficam nas opções da mutação, e
 * não em `mutate`, porque a linha pode sair da tela antes da resposta (filtro "Só pendentes").
 */
export function useFulfillPlan(cycleId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const undo = useDeleteGoalMovement();
  const checklistKey = keys.checklist(ws ?? '', cycleId);
  return useMutation({
    mutationFn: (item: ContributionItem) =>
      api.post<CreatedGoalMovement>(movementsPath(ws!, item.item_id), {
        fulfill_plan: true,
        cycle_id: cycleId,
      } satisfies CreateGoalMovementBody),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: checklistKey });
      const previous = qc.getQueriesData<CycleChecklist>({ queryKey: checklistKey });
      const patch = (i: ChecklistItem): ChecklistItem =>
        i.item_kind === 'goal_contribution' && i.item_id === item.item_id
          ? { ...i, is_settled: true, pending_cents: 0, deposited_cents: i.planned_cents }
          : i;
      qc.setQueriesData<CycleChecklist>({ queryKey: checklistKey }, (data) =>
        data ? { ...data, expenses: data.expenses.map(patch) } : data,
      );
      return { previous };
    },
    onSuccess: ({ movement }, item) => {
      toast.success(
        t('goals.checklist.deposited', {
          amount: formatMoney(movement.amount_cents),
          name: item.label,
        }),
        {
          onUndo: () =>
            void undo
              .mutateAsync(movement.id)
              .catch((error: unknown) => toast.error(errorMessage(error, movementErrors))),
        },
      );
    },
    onError: (error, _item, context) => {
      for (const [key, data] of context?.previous ?? []) qc.setQueryData(key, data);
      toast.error(errorMessage(error, movementErrors));
    },
    onSettled: () => invalidateGoals(qc, ws!),
  });
}

/**
 * "Não guardar neste ciclo" (FE-094): `PUT …/goals/{goalId}/plan` com 0 só neste ciclo. "Desfazer"
 * volta ao planejado de antes.
 */
export function useSkipContribution(cycleId: string) {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  const putPlan = (goalId: string, planned_cents: number) =>
    api.put<GoalPlan>(
      `${wsPath(ws!)}/cycles/${encodeURIComponent(cycleId)}/goals/${encodeURIComponent(goalId)}/plan`,
      { planned_cents },
    );
  const onError = (error: unknown) => void toast.error(errorMessage(error, movementErrors));
  return useMutation({
    mutationFn: (item: ContributionItem) => putPlan(item.item_id, 0),
    onSuccess: (_plan, item) => {
      toast.success(t('goals.checklist.skipped', { name: item.label }), {
        onUndo: () =>
          void putPlan(item.item_id, item.planned_cents)
            .then(() => invalidateGoals(qc, ws!))
            .catch(onError),
      });
      return invalidateGoals(qc, ws!);
    },
    onError,
  });
}
