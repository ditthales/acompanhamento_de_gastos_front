import { startRegistration } from '@simplewebauthn/browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { readSupport } from '../lib/device';
import type { CreatePasskeyValues } from '../schemas';
import type { Passkey, PasskeyCreationOptions } from '../types';

const PATH = '/v1/me/passkeys';
const pathOf = (id: string) => `${PATH}/${encodeURIComponent(id)}`;

/** O que este aparelho faz. Não muda com o app aberto. */
export function usePasskeySupport() {
  const { data } = useQuery({
    queryKey: keys.passkeySupport,
    queryFn: readSupport,
    staleTime: Infinity,
    networkMode: 'always',
  });
  return data ?? { biometrics: false, autofill: false };
}

export const usePasskeys = ({ enabled = true } = {}) =>
  useQuery({
    queryKey: keys.passkeys,
    queryFn: async ({ signal }) => (await api.get<{ data: Passkey[] }>(PATH, { signal })).data,
    enabled,
  });

/** Confere a senha, abre a janela do sistema e guarda a chave. */
export function useCreatePasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ password, name }: CreatePasskeyValues) => {
      const optionsJSON = await api.post<PasskeyCreationOptions>(`${PATH}/options`, { password });
      const credential = await startRegistration({
        optionsJSON: optionsJSON,
      });
      return api.post<Passkey>(PATH, { name, credential });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.passkeys }),
    // A senha não fica na memória depois da tentativa.
    gcTime: 0,
  });
}

export function useRenamePasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.patch<Passkey>(pathOf(id), { name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.passkeys }),
  });
}

export function useDeletePasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(pathOf(id)),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.passkeys }),
  });
}
