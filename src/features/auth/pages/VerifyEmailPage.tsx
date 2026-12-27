import { Button, Center, Loader } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '@/api/client';
import { errorMessage, isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import { t } from '@/i18n/pt-BR';
import { useHashSecret } from '@/lib/hash-secret';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { ResendVerificationButton } from '../components/ResendVerificationButton';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import type { VerifyEmailBody } from '../schemas';
import { useSession } from '../session';

type Result = { token: string } & (
  { status: 'pending' | 'done' | 'invalid' } | { status: 'error'; message: string }
);

/**
 * `/confirmar-email#token=…` (FE-113): confirma ao abrir, com ou sem login (BE-148). Repetir um
 * link de e-mail já confirmado também dá certo no servidor.
 */
export function VerifyEmailPage() {
  const [token] = useHashSecret('token');
  const queryClient = useQueryClient();
  const [result, setResult] = useState<Result | null>(null);
  const [retryIn, startRetry] = useCountdown();
  /** Uma chamada por link, mesmo com o efeito rodando duas vezes no `StrictMode`. */
  const started = useRef<string | null>(null);

  const verify = useCallback(
    async (current: string) => {
      setResult({ token: current, status: 'pending' });
      try {
        await api.post<void>('/v1/auth/email/verify', { token: current } satisfies VerifyEmailBody);
        // O link pode ser de outra conta: quem está logado busca o próprio estado de novo.
        queryClient.removeQueries({ queryKey: keys.me });
        setResult({ token: current, status: 'done' });
      } catch (error) {
        if (isApiError(error) && error.code === 'INVALID_TOKEN') {
          setResult({ token: current, status: 'invalid' });
          return;
        }
        if (isApiError(error) && error.code === 'RATE_LIMITED') startRetry(error.retryAfter);
        setResult({ token: current, status: 'error', message: errorMessage(error) });
      }
    },
    // `startRetry` só chama um `setState`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient],
  );

  useEffect(() => {
    if (!token || started.current === token) return;
    started.current = token;
    void verify(token);
  }, [token, verify]);

  if (!token) {
    return (
      <AuthFrame title={t('auth.reset.missingTitle')} subtitle={t('auth.verify.missing')}>
        <AskAnother />
      </AuthFrame>
    );
  }
  const status = result?.token === token ? result.status : 'pending';
  if (status === 'done') {
    return (
      <AuthFrame
        key="done"
        title={t('auth.verify.doneTitle')}
        subtitle={t('auth.verify.done')}
        focusTitle
      >
        <Continue />
      </AuthFrame>
    );
  }
  if (status === 'invalid') {
    return (
      <AuthFrame
        key="invalid"
        title={t('auth.reset.invalidTitle')}
        subtitle={t('auth.verify.invalid')}
        focusTitle
      >
        <AskAnother />
      </AuthFrame>
    );
  }
  if (result?.token === token && result.status === 'error') {
    return (
      <AuthFrame
        key="error"
        title={t('auth.verify.errorTitle')}
        subtitle={result.message}
        focusTitle
      >
        <Button fullWidth disabled={retryIn > 0} onClick={() => void verify(token)}>
          {retryIn > 0
            ? t('auth.forgot.retryIn', { time: formatCountdown(retryIn) })
            : t('actions.retry')}
        </Button>
        <AuthLink to="/">{t('errors.backToHome')}</AuthLink>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame key="pending" title={t('auth.verify.pendingTitle')}>
      <Center role="status">
        <Loader aria-label={t('app.loading')} />
      </Center>
    </AuthFrame>
  );
}

/** `/` manda quem não entrou para `/entrar`; o texto do botão diz qual dos dois vai acontecer. */
function Continue() {
  const signedIn = useSession().status === 'authenticated';
  return (
    <Button component={Link} to="/" fullWidth>
      {t(signedIn ? 'auth.verify.open' : 'auth.signIn.submit')}
    </Button>
  );
}

/** Outro link: na hora para quem está logado; os demais entram antes. */
function AskAnother() {
  const { status, user } = useSession();
  if (status === 'loading') return null;
  if (!user) {
    return (
      <Button component={Link} to="/entrar?next=%2Fconfiguracoes" fullWidth>
        {t('auth.verify.signInToResend')}
      </Button>
    );
  }
  if (user.email_verified_at !== null) return <Continue />;
  return (
    <>
      <ResendVerificationButton email={user.email} label={t('auth.reset.askAnother')} fullWidth />
      <AuthLink to="/">{t('auth.verify.open')}</AuthLink>
    </>
  );
}
