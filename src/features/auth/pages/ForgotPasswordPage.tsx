import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Stack, TextInput } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router';
import { api } from '@/api/client';
import { errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import { forgotPasswordSchema, type ForgotPasswordBody } from '../schemas';

/** Segundos até poder pedir o link de novo. */
export const RESEND_AFTER = 60;

/**
 * `/esqueci-a-senha` (FE-112): pede o link de troca (BE-147). A API responde igual para qualquer
 * e-mail, e a tela também: ela nunca diz se a conta existe. O e-mail digitado em `/entrar` vem no
 * estado da navegação, fora da URL.
 */
export function ForgotPasswordPage() {
  const state = useLocation().state as { email?: unknown } | null;
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resendIn, waitToResend] = useCountdown();
  const [blockedFor, block] = useCountdown();
  const forgot = useMutation({
    mutationFn: (body: ForgotPasswordBody) => api.post<void>('/v1/auth/password/forgot', body),
  });
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordBody>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: typeof state?.email === 'string' ? state.email : '' },
  });

  async function send(email: string) {
    setFormError(null);
    try {
      await forgot.mutateAsync({ email });
      setSentTo(email);
      waitToResend(RESEND_AFTER);
    } catch (error) {
      if (isApiError(error) && error.code === 'RATE_LIMITED') block(error.retryAfter);
      else setFormError(errorMessage(error));
    }
  }

  const alerts = (
    <>
      {blockedFor > 0 && (
        <Alert color="yellow" role="alert" title={t('auth.forgot.rateLimited')}>
          {/* Fora da região viva, para o leitor de tela não repetir a cada segundo. */}
          <span aria-live="off">
            {t('auth.forgot.retryIn', { time: formatCountdown(blockedFor) })}
          </span>
        </Alert>
      )}
      {formError && (
        <Alert color="red" role="alert">
          {formError}
        </Alert>
      )}
    </>
  );

  if (sentTo !== null) {
    return (
      <AuthFrame
        key="sent"
        title={t('auth.forgot.sentTitle')}
        subtitle={t('auth.forgot.sent')}
        focusTitle
      >
        {alerts}
        <Button
          variant="default"
          fullWidth
          loading={forgot.isPending}
          disabled={forgot.isPending || resendIn > 0 || blockedFor > 0}
          onClick={() => void send(sentTo)}
        >
          {resendIn > 0
            ? t('auth.forgot.resendIn', { time: formatCountdown(resendIn) })
            : t('auth.forgot.resend')}
        </Button>
        <AuthLink to="/entrar">{t('auth.forgot.back')}</AuthLink>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame key="ask" title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')}>
      {alerts}
      <form
        method="post"
        noValidate
        aria-label={t('auth.forgot.title')}
        onSubmit={(event) => void handleSubmit(({ email }) => send(email))(event)}
      >
        <Stack gap="md">
          <TextInput
            label={t('auth.signIn.email')}
            type="email"
            autoComplete="email"
            required
            error={errors.email?.message}
            {...register('email')}
          />
          <Button
            type="submit"
            fullWidth
            loading={forgot.isPending}
            disabled={forgot.isPending || blockedFor > 0}
          >
            {t('auth.forgot.submit')}
          </Button>
        </Stack>
      </form>
      <AuthLink to="/entrar">{t('auth.forgot.back')}</AuthLink>
    </AuthFrame>
  );
}
