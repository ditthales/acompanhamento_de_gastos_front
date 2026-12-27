import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { t } from '@/i18n/pt-BR';
import { hasUnsavedForm } from '@/lib/unsaved';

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
  const navigate = useNavigate();
  const { search } = useLocation();
  const [asked, setAsked] = useState<string | null>(null);

  const open = (workspaceId: string, next?: string) => {
    const path = switchPath(workspaceId, next);
    if (hasUnsavedForm() || new URLSearchParams(search).has('dialog')) setAsked(path);
    else void navigate(path);
  };

  return {
    open,
    confirmDialog: (
      <ConfirmDialog
        opened={asked !== null}
        title={t('workspaces.unsaved.title')}
        message={t('workspaces.unsaved.message')}
        confirmLabel={t('workspaces.unsaved.confirm')}
        cancelLabel={t('workspaces.unsaved.cancel')}
        onConfirm={() => asked && void navigate(asked)}
        onCancel={() => setAsked(null)}
      />
    ),
  };
}
