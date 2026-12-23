import { useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** `navigator.onLine` só garante o `false`: com `true`, a culpa pode ser do servidor ou da rede. */
export const useOffline = (): boolean => useSyncExternalStore(subscribe, () => !navigator.onLine);
