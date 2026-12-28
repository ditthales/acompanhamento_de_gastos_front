import type { ReactNode } from 'react';
import { useGuardedNavigate } from '@/components/useGuardedNavigate';
import { t } from '@/i18n/pt-BR';

/** Endereço que abre um espaço e depois leva a `next` (padrão: o início dele). */
export const switchPath = (workspaceId: string, next = '/') =>
  `/trocar-espaco/${encodeURIComponent(workspaceId)}` +
  (next === '/' ? '' : `?next=${encodeURIComponent(next)}`);

/**
 * Abrir outro espaço (FE-140). Com um formulário preenchido ou um diálogo aberto, pergunta antes. A
 * troca acontece numa rota própria, com a tela atual já desmontada: nada do espaço anterior aparece no
 * novo.
 */
export function useOpenWorkspace(): {
  open: (workspaceId: string, next?: string) => void;
  confirmDialog: ReactNode;
} {
  const { go, confirmDialog } = useGuardedNavigate({
    title: t('workspaces.unsaved.title'),
    message: t('workspaces.unsaved.message'),
    confirmLabel: t('workspaces.unsaved.confirm'),
    cancelLabel: t('workspaces.unsaved.cancel'),
  });
  return { open: (workspaceId, next) => go(switchPath(workspaceId, next)), confirmDialog };
}
