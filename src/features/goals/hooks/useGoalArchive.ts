import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useArchiveGoal, useUpdateGoal } from '../api';
import type { Goal } from '../types';

/** Arquivar e restaurar com os avisos, como o `ArchiveAction` espera: na lista e na página. */
export function useGoalArchive() {
  const archive = useArchiveGoal();
  const update = useUpdateGoal();
  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };
  return {
    onArchive: ({ id, name }: Goal) =>
      run(() => archive.mutateAsync(id), t('registry.archivedToast', { name })),
    onRestore: ({ id, name }: Goal) =>
      run(
        () => update.mutateAsync({ id, body: { archived: false } }),
        t('registry.restored', { name }),
      ),
  };
}
