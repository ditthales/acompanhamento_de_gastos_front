import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import { notePasswordSignIn } from '@/features/passkeys/lib/invite';
import { useAnonymousOutlet } from '../guards';
import { signInOverPending } from '../pending-logout';
import type { LoginBody } from '../schemas';
import { useSession } from '../session';
import type { AuthResponse } from '../types';

/**
 * `POST /v1/auth/login` (BE-012). No sucesso grava a sessão (FE-003); quem navega é o
 * `RequireAnonymous`, que leva ao `next` validado ou a `/`. O `401` desta rota não dispara a
 * renovação de sessão do cliente (FE-002), porque ela fica em `/v1/auth/*`.
 */
export function useLogin() {
  const session = useSession();
  const outlet = useAnonymousOutlet();
  return useMutation({
    mutationFn: async (body: LoginBody) => {
      const res = await signInOverPending(() => api.post<AuthResponse>('/v1/auth/login', body));
      await session.login(res);
      outlet?.signedIn();
      notePasswordSignIn();
      return res;
    },
  });
}
