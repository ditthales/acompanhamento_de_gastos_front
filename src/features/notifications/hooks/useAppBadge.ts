import { useEffect, useSyncExternalStore } from 'react';
import { dueCount, useDueEverywhere } from '@/features/dashboard/hooks/useDueItems';
import { allowWorkerBadge, isBadgeSupported, setBadge } from '@/lib/app-badge';
import { readPreference, writePreference } from '@/lib/storage';
import { useNotificationDevice } from './useNotifications';

const PREFERENCE = 'app-badge';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const isWanted = () => readPreference<boolean>(PREFERENCE) !== false;

/** "Número no ícone": ligado por padrão, só neste aparelho. */
export function useBadgePreference(): [boolean, (wanted: boolean) => void] {
  const wanted = useSyncExternalStore(subscribe, isWanted);
  const change = (value: boolean) => {
    writePreference(PREFERENCE, value);
    listeners.forEach((listener) => listener());
  };
  return [wanted, change];
}

/**
 * Mantém o número do ícone igual ao que vence hoje ou está atrasado, somando os espaços da pessoa, como o
 * lembrete (FE-159). Só com as notificações ligadas neste aparelho. Sem conexão, fica o último.
 */
export function useAppBadge(): void {
  const { state } = useNotificationDevice();
  const [wanted] = useBadgePreference();
  const supported = isBadgeSupported();
  const enabled = supported && state === 'on' && wanted;
  const everywhere = useDueEverywhere({ enabled });
  // Um espaço que ainda não respondeu deixaria o número menor do que é.
  const known = everywhere.every(({ due }) => due !== undefined);
  const count = everywhere.reduce((sum, { due }) => sum + (due ? dueCount(due) : 0), 0);

  // `undefined`: ainda não se sabe se as notificações estão ligadas, então nada muda.
  const decided = supported && state !== undefined;
  useEffect(() => {
    if (!decided) return;
    void allowWorkerBadge(enabled);
    if (!enabled) void setBadge(0);
  }, [decided, enabled]);
  useEffect(() => {
    if (enabled && known) void setBadge(count);
  }, [enabled, known, count]);
}
