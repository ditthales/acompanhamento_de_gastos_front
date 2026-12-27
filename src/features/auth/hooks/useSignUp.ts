import { useMutation } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { api } from '@/api/client';
import { useAnonymousOutlet } from '../guards';
import { signInOverPending } from '../pending-logout';
import type { RegisterBody } from '../schemas';
import { useSession } from '../session';
import type { AuthResponse } from '../types';

/** Para onde o cadastro leva: o primeiro acesso (FE-014). */
export const AFTER_SIGN_UP = '/bem-vindo';

/**
 * `POST /v1/auth/register` (BE-011). No sucesso, avisa o `RequireAnonymous` que o destino é
 * `/bem-vindo` e grava a sessão (FE-003); o guarda vê a sessão e leva para lá com `replace`.
 * Fora dele (`/convite`, FE-142), a própria tela segue quando a sessão começa.
 * Navegar daqui disputaria com o redirecionamento do guarda para `/` (ou o `next`).
 */
export function useSignUp() {
  const session = useSession();
  const outlet = useAnonymousOutlet();
  return useMutation({
    mutationFn: async (body: RegisterBody) => {
      const res = await signInOverPending(() => api.post<AuthResponse>('/v1/auth/register', body));
      flushSync(() => outlet?.setAfterAuth(AFTER_SIGN_UP));
      try {
        await session.login(res);
      } catch (error) {
        outlet?.setAfterAuth(null);
        throw error;
      }
      return res;
    },
  });
}
