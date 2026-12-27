import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useToday } from './useToday';

/** Tempo mínimo com o indicador na tela: com a resposta na hora, ele só piscaria. */
const MIN_BUSY_MS = 600;

export type RefreshStatus = 'idle' | 'busy' | 'done';

/**
 * Atualizar tudo o que está na tela (FE-152), pelo gesto de puxar ou pelo menu, e sozinho quando o dia
 * vira. O que já aparece continua lá até a resposta chegar, e também se ela falhar.
 */
export function useRefresh() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RefreshStatus>('idle');
  const running = useRef(false);

  // Atrasos e "vence hoje" também vêm do servidor.
  const today = useToday();
  const shownDay = useRef(today);
  useEffect(() => {
    if (shownDay.current === today) return;
    shownDay.current = today;
    void queryClient.invalidateQueries();
  }, [today, queryClient]);

  const refresh = async () => {
    if (running.current) return;
    if (!navigator.onLine) {
      toast.error(t('refresh.offline'), { title: t('refresh.offlineTitle') });
      return;
    }
    running.current = true;
    setStatus('busy');
    await Promise.all([
      queryClient.invalidateQueries(),
      new Promise((resolve) => setTimeout(resolve, MIN_BUSY_MS)),
    ]);
    running.current = false;
    // Com dados antigos na tela, só este aviso conta que a busca falhou.
    const failed = queryClient
      .getQueryCache()
      .findAll({ type: 'active' })
      .some(({ state }) => state.status === 'error' && state.data !== undefined);
    setStatus(failed ? 'idle' : 'done');
    if (failed) toast.error(t('refresh.failed'));
  };

  return { status, refresh };
}
