import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { hasUnsavedWork } from '@/app/app-update';
import { api } from '@/api/client';
import { useSession } from '@/features/auth/session';
import type { DeviceAccounts } from '@/features/auth/types';
import { isOpenMessage, ownUrl } from '@/lib/push-message';
import { pushStatusQuery } from '../hooks/useNotifications';
import { syncDevice } from '../lib/push';

/** As contas logadas aqui, só pelo servidor: sem resposta, ninguém perde as notificações (FE-174). */
const signedInAccounts = () =>
  api.get<DeviceAccounts>('/v1/auth/accounts').then(
    ({ data }) => data.map(({ id }) => id),
    () => null,
  );

/** Mantém o registro deste aparelho em dia com a sessão e abre o que foi tocado (FE-158). */
export function NotificationSync() {
  const { user, serverDown, unconfirmed } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const userId = user?.id;
  const connected = !serverDown && !unconfirmed;

  useEffect(() => {
    if (!userId || !connected) return;
    const loadKey = async () => (await qc.fetchQuery(pushStatusQuery)).public_key;
    // Se falhar, na próxima abertura tenta de novo.
    void syncDevice(userId, loadKey, signedInAccounts).catch(() => undefined);
  }, [userId, connected, qc]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const container = navigator.serviceWorker;
    const onMessage = ({ data }: MessageEvent<unknown>) => {
      // Com algo pela metade, a janela só veio para a frente.
      if (!isOpenMessage(data) || hasUnsavedWork()) return;
      const { pathname, search, hash } = new URL(ownUrl(data.url, window.location.origin));
      void navigate(pathname + search + hash);
    };
    container.addEventListener('message', onMessage);
    return () => container.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}
