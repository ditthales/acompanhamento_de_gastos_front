import { createContext, useEffect, useState } from 'react';
import { hasUnsavedWork } from '@/app/app-update';

const CHECK_MS = 1_000;

/** Sem conexão, no app instalado: dá para ver, e não para mudar (FE-156). `useCan` já considera. */
export const ConsultingContext = createContext(false);

/**
 * Os botões de mudar somem quando falta conexão, mas nunca no meio de um formulário: eles levariam junto
 * o que a pessoa digitou. Espera ela terminar.
 */
export function useConsulting(disconnected: boolean): boolean {
  const [consulting, setConsulting] = useState(disconnected);
  if (!disconnected && consulting) setConsulting(false);

  useEffect(() => {
    if (!disconnected || consulting) return;
    const check = () => {
      if (!hasUnsavedWork()) setConsulting(true);
    };
    const timer = setInterval(check, CHECK_MS);
    const first = setTimeout(check);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [disconnected, consulting]);

  return disconnected && consulting;
}
