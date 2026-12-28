import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import { savedAccounts } from '@/features/offline/storage';
import { hasPendingLogout } from '../pending-logout';
import type { DeviceAccount, DeviceAccounts } from '../types';

/** Curto: em `/entrar`, o formulário espera a lista para não descer quando ela chega. */
const TIMEOUT_MS = 3_000;

/** Quem saiu sem resposta do servidor ainda está na lista dele, mas já saiu para a pessoa (FE-102). */
const stillHere = ({ id }: DeviceAccount) => !hasPendingLogout(id);

async function load(): Promise<DeviceAccount[]> {
  try {
    const { data } = await api.get<DeviceAccounts>('/v1/auth/accounts', {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return data.filter(stillHere);
  } catch (error) {
    // O servidor recusou: não há o que mostrar. Sem resposta dele, valem as contas que dá para abrir.
    if (isApiError(error) && error.status >= 400 && error.status < 500) return [];
    return (await savedAccounts()).filter(stillHere);
  }
}

/**
 * As contas com sessão neste navegador (BE-212, FE-173), a aberta também. Sem conexão, só as que têm dados
 * guardados no aparelho, e sem o e-mail, que nunca fica guardado (D-042).
 */
export function useDeviceAccounts() {
  return useQuery({ queryKey: keys.deviceAccounts, queryFn: load, retry: false });
}
