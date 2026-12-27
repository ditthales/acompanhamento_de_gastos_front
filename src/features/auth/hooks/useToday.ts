import { useSyncExternalStore } from 'react';
import { todayIn } from '@/lib/dates';
import { useSession } from '../session';

/** De quanto em quanto tempo confere se o dia virou com o app aberto. */
const CHECK_MS = 30_000;

function subscribe(listener: () => void) {
  const timer = setInterval(listener, CHECK_MS);
  document.addEventListener('visibilitychange', listener);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', listener);
  };
}

/**
 * Hoje (`YYYY-MM-DD`) no fuso da pessoa, que muda à meia-noite e ao voltar para o app no dia seguinte
 * (FE-152). Para o valor inicial de um formulário, use `todayIn` ao abrir: ele não pode mudar sozinho.
 */
export function useToday(): string {
  const timeZone = useSession().user?.timezone;
  return useSyncExternalStore(subscribe, () => todayIn(timeZone));
}
