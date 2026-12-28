import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { hasUnsavedForm } from '@/lib/unsaved';
import { ConfirmDialog } from './ConfirmDialog';

export interface LeaveQuestion {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
}

/**
 * Sair desta tela para outro espaço (FE-140) ou outra conta (FE-173). Com um formulário preenchido ou um
 * diálogo aberto, pergunta antes. `state` vai junto no endereço novo.
 */
export function useGuardedNavigate(question: LeaveQuestion): {
  go: (path: string, state?: unknown) => void;
  confirmDialog: ReactNode;
} {
  const navigate = useNavigate();
  const { search } = useLocation();
  const [asked, setAsked] = useState<{ path: string; state?: unknown } | null>(null);

  const go = (path: string, state?: unknown) => {
    if (hasUnsavedForm() || new URLSearchParams(search).has('dialog')) setAsked({ path, state });
    else void navigate(path, { state });
  };

  return {
    go,
    confirmDialog: (
      <ConfirmDialog
        opened={asked !== null}
        {...question}
        onConfirm={() => asked && void navigate(asked.path, { state: asked.state })}
        onCancel={() => setAsked(null)}
      />
    ),
  };
}
