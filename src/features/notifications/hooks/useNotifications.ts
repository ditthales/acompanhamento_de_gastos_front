import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { keys } from '@/api/keys';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { deviceSupport, readDevice, sendTest, turnOff, turnOn } from '../lib/push';
import type { NotificationPreferences, PushStatus } from '../types';

/** A chave pública só muda se o servidor for refeito. */
export const pushStatusQuery = queryOptions({
  queryKey: keys.pushStatus,
  queryFn: ({ signal }) => api.get<PushStatus>('/v1/me/push', { signal }),
  staleTime: Infinity,
});

/**
 * O estado das notificações neste aparelho. `undefined` enquanto não se sabe, sem suporte, na conta de
 * demonstração ou com o servidor sem as chaves: nesses casos, não há o que mostrar.
 */
export function useNotificationDevice() {
  const { user } = useSession();
  const possible = user?.is_demo !== true && deviceSupport() !== 'unsupported';
  const status = useQuery({ ...pushStatusQuery, enabled: possible });
  const device = useQuery({
    queryKey: keys.pushDevice,
    queryFn: () => readDevice(user!.id),
    enabled: possible && user !== null,
    // A permissão muda nos ajustes do sistema, fora do app.
    staleTime: 0,
  });
  const publicKey = status.data?.enabled ? status.data.public_key : null;
  return { state: publicKey ? device.data : undefined, publicKey };
}

/** Liga e desliga neste aparelho. `turnOn` precisa ser chamado direto no toque da pessoa. */
export function useNotificationSwitch(publicKey: string | null) {
  const { user } = useSession();
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: async (asked: Promise<NotificationPermission> | null) => {
      if (asked) return turnOn(user!.id, publicKey!, asked);
      await turnOff(user!.id);
      return 'off' as const;
    },
    onSuccess: (state) => qc.setQueryData(keys.pushDevice, state),
    onError: (error) => {
      toast.error(errorMessage(error));
      void qc.invalidateQueries({ queryKey: keys.pushDevice });
    },
  });
  return {
    isPending: change.isPending,
    turnOn: (onDone?: () => void) =>
      change.mutate(Notification.requestPermission(), {
        onSuccess: (state) => {
          if (state === 'on') toast.success(t('notifications.turnedOn'));
          onDone?.();
        },
      }),
    turnOff: () => change.mutate(null),
  };
}

export function useSendTest() {
  return useMutation({
    mutationFn: sendTest,
    onSuccess: () => toast.success(t('notifications.testSent')),
    onError: (error) => toast.error(errorMessage(error)),
  });
}

const PREFERENCES = '/v1/me/notification-preferences';

export function useNotificationPreferences(enabled: boolean) {
  return useQuery({
    queryKey: keys.notificationPreferences,
    queryFn: ({ signal }) => api.get<NotificationPreferences>(PREFERENCES, { signal }),
    enabled,
  });
}

/** Muda na hora e volta se o servidor não aceitar. */
export function useUpdatePreferences() {
  const qc = useQueryClient();
  const queryKey = keys.notificationPreferences;
  return useMutation({
    // Uma por vez, na ordem: duas mudanças seguidas não se desfazem.
    scope: { id: 'notification-preferences' },
    mutationFn: (patch: Partial<NotificationPreferences>) =>
      api.patch<NotificationPreferences>(PREFERENCES, patch),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey });
      const before = qc.getQueryData<NotificationPreferences>(queryKey);
      if (before) qc.setQueryData(queryKey, { ...before, ...patch });
      return { before };
    },
    onError: (error, _, context) => {
      if (context?.before) qc.setQueryData(queryKey, context.before);
      toast.error(errorMessage(error), { title: t('notifications.notSaved') });
      void qc.invalidateQueries({ queryKey });
    },
    // Tirar as receitas muda o que vence em todos os espaços (FE-159).
    onSettled: (_data, _error, patch) =>
      patch.include_income === undefined
        ? undefined
        : qc.invalidateQueries({
            predicate: ({ queryKey: key }) => key[0] === 'ws' && key[4] === 'due-items',
          }),
  });
}
