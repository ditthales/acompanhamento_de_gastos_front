import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useIsDemo } from './use-is-demo';

/** Quem já voltou ao início e ainda não abriu um ciclo: o segundo `404` seguido não tenta de novo. */
const recovering = new WeakSet<QueryClient>();

/**
 * Os dados da demonstração são refeitos às 5h, e os ciclos ganham outros `id`. Um ciclo não encontrado
 * leva ao atual, com o cache limpo, em vez da tela de "não encontrado" (FE-148). Devolve se está
 * voltando. Nas outras contas não faz nada.
 */
export function useDemoRecovery({ notFound, loaded }: { notFound: boolean; loaded: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isDemo = useIsDemo();
  // Lido ao montar, e não a cada desenho: a tela que está saindo continua no carregamento até sair.
  const [arrived, setArrived] = useState(() => recovering.has(queryClient));
  if (arrived && loaded) setArrived(false);
  const recover = isDemo && notFound && !arrived;

  useEffect(() => {
    if (loaded) recovering.delete(queryClient);
  }, [loaded, queryClient]);

  useEffect(() => {
    if (!recover || recovering.has(queryClient)) return;
    recovering.add(queryClient);
    toast.success(t('demo.rebuilt'));
    // Tudo menos o ciclo que falhou: sem ele no cache, a tela que está saindo o buscaria de novo.
    queryClient.removeQueries({ predicate: ({ state }) => state.status !== 'error' });
    void navigate('/', { replace: true });
  }, [recover, queryClient, navigate]);

  return recover;
}
