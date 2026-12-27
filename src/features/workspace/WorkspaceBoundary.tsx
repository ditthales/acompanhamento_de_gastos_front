import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { switchPath } from './switch';

/** A API diz que o espaço da sessão mudou por fora: saíram com a pessoa dele, ou o arquivaram. */
const CHANGED = new Set(['WORKSPACE_NOT_FOUND', 'WORKSPACE_ARCHIVED']);

/**
 * Perder o espaço no meio do uso (FE-140): confere a lista no servidor e, se a pessoa não é mais dele,
 * abre o padrão com um aviso. Arquivado por outra pessoa: continua aberto, só para leitura.
 */
export function WorkspaceBoundary() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const session = useSession();
  const latest = useRef({ session, navigate });
  useEffect(() => {
    latest.current = { session, navigate };
  });

  useEffect(() => {
    let checking = false;
    async function check() {
      if (checking) return;
      checking = true;
      const { workspaces, workspaceId, reloadWorkspaces } = latest.current.session;
      const name = workspaces.find((w) => w.id === workspaceId)?.name;
      try {
        const { current, fallback } = await reloadWorkspaces();
        if (current === 'lost' && fallback) {
          toast.error(
            t('workspaces.lost.message', {
              name: name ?? t('workspaces.lost.unnamed'),
              fallback: fallback.name,
            }),
            { title: t('workspaces.lost.title') },
          );
          void latest.current.navigate(switchPath(fallback.id), { replace: true });
        }
      } catch {
        // Sem resposta do servidor: o próximo erro confere de novo.
      } finally {
        checking = false;
      }
    }
    const failed = (error: unknown) => isApiError(error) && CHANGED.has(error.code);
    const offQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      const [scope, ws] = event.query.queryKey as readonly unknown[];
      if (scope !== 'ws' || ws !== latest.current.session.workspaceId) return;
      if (failed(event.action.error)) void check();
    });
    const offMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      if (failed(event.action.error)) void check();
    });
    return () => {
      offQueries();
      offMutations();
    };
  }, [queryClient]);

  return <Outlet />;
}
