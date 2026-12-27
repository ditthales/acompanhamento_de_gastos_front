import { useSyncExternalStore } from 'react';

const QUERY = '(display-mode: standalone)';

/** O app foi aberto pelo ícone da tela inicial, sem a barra do navegador (FE-151)? */
export function isStandalone(): boolean {
  // `navigator.standalone` só existe no Safari do iPhone e do iPad.
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || window.matchMedia(QUERY).matches;
}

function subscribe(listener: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

/** Acompanha quem instala o app com ele aberto: no computador, a janela muda sem recarregar. */
export const useStandalone = (): boolean => useSyncExternalStore(subscribe, isStandalone);
