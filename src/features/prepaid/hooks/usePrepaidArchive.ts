import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useArchivePrepaidCard, useUpdatePrepaidCard } from '../api';
import type { PrepaidCard } from '../types';

/** Arquivar, com "Desfazer", e restaurar, com os avisos: como o `ArchiveAction` espera. */
export function usePrepaidArchive() {
  const archive = useArchivePrepaidCard();
  const update = useUpdatePrepaidCard();
  const onRestore = async ({ id, name }: PrepaidCard) => {
    try {
      await update.mutateAsync({ id, body: { archived: false } });
      toast.success(t('registry.restored', { name }));
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };
  const onArchive = async (card: PrepaidCard) => {
    try {
      await archive.mutateAsync(card.id);
      toast.success(t('registry.archivedToast', { name: card.name }), {
        // O erro já virou aviso.
        onUndo: () => void onRestore(card).catch(() => undefined),
      });
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };
  return { onArchive, onRestore };
}
