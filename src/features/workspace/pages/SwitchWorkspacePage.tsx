import { Center, Loader } from '@mantine/core';
import { useEffect } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from '@/components/Toast';
import { safeNext } from '@/features/auth/next';
import { useSession } from '@/features/auth/session';
import { findArchived } from '@/features/auth/workspace-choice';
import { t } from '@/i18n/pt-BR';

/**
 * `/trocar-espaco/:workspaceId?next=` (FE-140): abre o espaço nesta aba e segue para `next`, com o
 * endereço no lugar deste no histórico. Fora do `Layout`, para a tela do espaço anterior já não existir
 * quando a sessão muda.
 */
export function SwitchWorkspacePage() {
  const { workspaceId: id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { workspaceId, workspaces, switchWorkspace } = useSession();
  const target = workspaces.find((w) => w.id === id);

  useEffect(() => {
    if (workspaceId === id) return;
    if (target) {
      switchWorkspace(target);
      return;
    }
    let left = false;
    void findArchived(id).then((archived) => {
      if (left) return;
      if (archived) return switchWorkspace(archived);
      toast.error(t('workspaces.notFound'));
      void navigate('/', { replace: true });
    });
    return () => {
      left = true;
    };
  }, [id, target, workspaceId, switchWorkspace, navigate]);

  if (workspaceId === id) return <Navigate to={safeNext(params.get('next')) ?? '/'} replace />;
  return (
    <Center mih="100dvh" role="status" aria-live="polite">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}
