import {
  startAuthentication,
  WebAuthnAbortService,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/browser';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useAnonymousOutlet } from '@/features/auth/guards';
import { signInOverPending } from '@/features/auth/pending-logout';
import { useSession } from '@/features/auth/session';
import type { AuthResponse } from '@/features/auth/types';
import { wasDismissed } from '../lib/ceremony';
import type { PasskeyRequestOptions } from '../types';
import { usePasskeySupport } from './usePasskeys';

/** O desafio vale 5 minutos no servidor: troca um pouco antes. */
export const OPTIONS_FRESH_MS = 4 * 60_000;

/** Já esperando quando a pessoa toca: a janela do sistema precisa abrir logo depois do toque. */
const signInOptionsQuery = queryOptions({
  queryKey: keys.passkeyOptions,
  queryFn: () => api.post<PasskeyRequestOptions>('/v1/auth/passkey/options'),
  staleTime: OPTIONS_FRESH_MS,
  refetchInterval: OPTIONS_FRESH_MS,
  gcTime: 0,
  retry: false,
});

/**
 * Entrar com a chave de acesso (FE-160): pelo botão ou pela sugestão no campo de e-mail. As duas usam o
 * mesmo desafio, porque só uma fica aberta por vez. Quem navega é o `RequireAnonymous`, como no login.
 */
export function usePasskeySignIn({
  onError,
  paused,
}: {
  onError: (error: unknown) => void;
  /** Outra entrada em andamento, ou o servidor pediu para esperar. */
  paused: boolean;
}) {
  const session = useSession();
  const outlet = useAnonymousOutlet();
  const qc = useQueryClient();
  const support = usePasskeySupport();
  const { data: options } = useQuery({
    ...signInOptionsQuery,
    enabled: support.biometrics || support.autofill,
  });
  const [pending, setPending] = useState(false);
  /** Quem abriu a janela que está valendo: a da sugestão fecha com a tela, a do botão não. */
  const open = useRef<'field' | 'button' | null>(null);

  async function finish(credential: AuthenticationResponseJSON) {
    setPending(true);
    try {
      const res = await signInOverPending(() =>
        api.post<AuthResponse>('/v1/auth/passkey/login', { credential }),
      );
      await session.login(res);
      outlet?.signedIn();
    } catch (error) {
      onError(error);
      // O desafio já foi gasto.
      void qc.invalidateQueries({ queryKey: keys.passkeyOptions });
    } finally {
      setPending(false);
    }
  }

  async function signIn() {
    open.current = 'button';
    setPending(true);
    try {
      const optionsJSON = await qc.fetchQuery(signInOptionsQuery);
      await finish(await startAuthentication({ optionsJSON }));
    } catch (error) {
      if (!wasDismissed(error)) onError(error);
    } finally {
      open.current = null;
      setPending(false);
    }
  }

  const latest = useRef(finish);
  useEffect(() => {
    latest.current = finish;
  });
  const suggesting = support.autofill && options !== undefined && !pending && !paused;
  useEffect(() => {
    if (!suggesting) return;
    open.current = 'field';
    startAuthentication({ optionsJSON: options, useBrowserAutofill: true }).then(
      (credential) => latest.current(credential),
      // Sem a sugestão, o formulário e o botão continuam.
      () => undefined,
    );
    return () => {
      if (open.current !== 'field') return;
      open.current = null;
      WebAuthnAbortService.cancelCeremony();
    };
  }, [suggesting, options]);

  return { support, pending, signIn: () => void signIn() };
}
