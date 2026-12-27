import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Stack } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useHashSecret } from '@/lib/hash-secret';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { NewPasswordFields } from '../components/NewPasswordFields';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import {
  resetFormSchema,
  type ResetFormValues,
  type ResetPasswordBody,
  type SignInNotice,
} from '../schemas';
import { useSession } from '../session';

/**
 * `/redefinir-senha#token=…` (FE-112): grava a senha nova pelo link do e-mail (BE-147). Fica fora do
 * `RequireAnonymous`: quem está logado também pode trocar, e sai ao concluir, porque o servidor
 * encerra todas as sessões.
 */
export function ResetPasswordPage() {
  const [token] = useHashSecret('token');
  const [refused, setRefused] = useState<string | null>(null);
  if (!token || refused === token) {
    return (
      <AuthFrame
        key="invalid"
        title={t(token ? 'auth.reset.invalidTitle' : 'auth.reset.missingTitle')}
        subtitle={t(token ? 'auth.reset.invalid' : 'auth.reset.missing')}
        focusTitle={Boolean(token)}
      >
        <Button component={Link} to="/esqueci-a-senha" fullWidth>
          {t('auth.reset.askAnother')}
        </Button>
        <AuthLink to="/entrar">{t('auth.forgot.back')}</AuthLink>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame key="form" title={t('auth.reset.title')} subtitle={t('auth.reset.subtitle')}>
      <ResetForm token={token} onInvalid={() => setRefused(token)} />
    </AuthFrame>
  );
}

function ResetForm({ token, onInvalid }: { token: string; onInvalid: () => void }) {
  const session = useSession();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const [retryIn, startRetry] = useCountdown();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { new_password: '', confirm: '' },
  });
  const reset = useMutation({
    mutationFn: (body: ResetPasswordBody) => api.post<void>('/v1/auth/password/reset', body),
  });

  const onSubmit = handleSubmit(async ({ new_password }) => {
    setFormError(null);
    try {
      await reset.mutateAsync({ token, new_password });
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === 'INVALID_TOKEN') return onInvalid();
        if (error.code === 'RATE_LIMITED') return startRetry(error.retryAfter);
        if (error.code === 'VALIDATION_ERROR' && applyFieldErrors(error, setError) > 0) return;
      }
      setFormError(errorMessage(error));
      return;
    }
    // O token de acesso desta aba ainda valeria por alguns minutos: sai também aqui.
    if (session.status !== 'anonymous') await session.logout();
    await navigate('/entrar', {
      replace: true,
      state: { notice: 'password-reset' } satisfies SignInNotice,
    });
  });

  return (
    <>
      {retryIn > 0 && (
        <Alert color="yellow" role="alert" title={t('auth.signIn.rateLimited')}>
          <span aria-live="off">
            {t('auth.forgot.retryIn', { time: formatCountdown(retryIn) })}
          </span>
        </Alert>
      )}
      {formError && (
        <Alert color="red" role="alert">
          {formError}
        </Alert>
      )}
      {/* `method="post"`: se o JavaScript falhar, a senha não vai para a URL como GET. */}
      <form
        method="post"
        noValidate
        aria-label={t('auth.reset.title')}
        onSubmit={(event) => void onSubmit(event)}
      >
        <Stack gap="md">
          {/* Para o gerenciador de senhas saber de qual conta é a senha nova. */}
          {session.user && (
            <input
              type="email"
              autoComplete="username"
              value={session.user.email}
              readOnly
              hidden
            />
          )}
          <NewPasswordFields
            label={t('auth.reset.password')}
            password={{ input: register('new_password'), error: errors.new_password?.message }}
            confirm={{ input: register('confirm'), error: errors.confirm?.message }}
          />
          <Button
            type="submit"
            fullWidth
            loading={isSubmitting}
            disabled={isSubmitting || retryIn > 0}
          >
            {t('auth.reset.submit')}
          </Button>
        </Stack>
      </form>
      {session.status === 'authenticated' ? (
        <AuthLink to="/">{t('errors.backToHome')}</AuthLink>
      ) : (
        <AuthLink to="/entrar">{t('auth.forgot.back')}</AuthLink>
      )}
    </>
  );
}
