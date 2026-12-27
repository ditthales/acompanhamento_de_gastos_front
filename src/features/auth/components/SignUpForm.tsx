import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Anchor, Button, Stack, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useCountdown } from '../hooks/useCountdown';
import { useSignUp } from '../hooks/useSignUp';
import { readInvite, signUpSchema, type SignUpData, type SignUpValues } from '../schemas';
import { NewPasswordFields } from './NewPasswordFields';

/**
 * Cria a conta (BE-011). Em `/cadastro`, leva ao primeiro acesso. O backend já cria o workspace, a pessoa "eu" e as
 * categorias padrão. Convite recusado abre o campo do código aqui mesmo, sem perder o que foi
 * digitado.
 */
export function SignUpForm({
  inviteCode,
  email: fixedEmail,
  signInTo = '/entrar',
  onRefused,
}: {
  inviteCode: string | null;
  /** O e-mail do convite para um espaço (FE-142): vem preenchido e não muda. */
  email?: string;
  /** Para onde vai quem descobre aqui que o e-mail já tem conta. */
  signInTo?: string;
  onRefused: () => void;
}) {
  const signUp = useSignUp();
  const [formError, setFormError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [retryIn, setRetryIn] = useCountdown();
  const [refused, setRefused] = useState<{ withCode: boolean } | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<SignUpValues, unknown, SignUpData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      display_name: '',
      email: fixedEmail ?? '',
      password: '',
      confirm: '',
      invite_code: '',
    },
  });

  // O campo do código aparece com a recusa, no alto do formulário: o foco leva até ele.
  useEffect(() => {
    if (refused) setFocus('invite_code');
  }, [refused, setFocus]);

  const onSubmit = handleSubmit(async ({ display_name, email, password, invite_code }) => {
    const code = refused ? readInvite(invite_code) : inviteCode;
    if (refused && !code) {
      setError('invite_code', { message: t('auth.invite.codeRequired') }, { shouldFocus: true });
      return;
    }
    setFormError(null);
    setEmailTaken(false);
    try {
      await signUp.mutateAsync({
        display_name,
        email,
        password,
        ...(code && { invite_code: code }),
      });
    } catch (error) {
      if (!isApiError(error)) {
        setFormError(errorMessage(error));
        return;
      }
      if (error.code === 'EMAIL_TAKEN') {
        setEmailTaken(true);
        setError('email', { type: 'server', message: t('auth.signUp.emailTaken') });
        return;
      }
      if (error.code === 'REGISTRATION_NOT_ALLOWED') {
        // Com o e-mail fixo, o convite é o do link: a tela confere se ele ainda vale.
        if (fixedEmail) setFormError(t('auth.invite.refused'));
        else setRefused({ withCode: Boolean(code) });
        onRefused();
        return;
      }
      if (error.code === 'RATE_LIMITED') {
        setRetryIn(error.retryAfter);
        return;
      }
      if (error.code === 'VALIDATION_ERROR' && applyFieldErrors(error, setError) > 0) return;
      setFormError(errorMessage(error));
    }
  });

  const pending = signUp.isPending;

  return (
    <>
      {retryIn > 0 && (
        <Alert color="yellow" role="alert">
          {t('auth.signUp.rateLimited', { seconds: retryIn })}
        </Alert>
      )}
      {formError && (
        <Alert color="red" role="alert">
          {formError}
        </Alert>
      )}

      {refused && (
        <Alert color="yellow" role="alert">
          {refused.withCode
            ? `${t('auth.invite.refused')} ${t('auth.invite.refusedEmail')}`
            : t('auth.invite.needed')}
        </Alert>
      )}

      {/* `method="post"`: se o JavaScript falhar, a senha não vai para a URL como GET. */}
      <form
        method="post"
        noValidate
        aria-label={t('auth.signUpTitle')}
        onSubmit={(event) => void onSubmit(event)}
      >
        <Stack gap="md">
          {refused && (
            <TextInput
              label={t('auth.invite.code')}
              description={t('auth.invite.codeHint')}
              autoComplete="off"
              required
              error={errors.invite_code?.message}
              {...register('invite_code')}
            />
          )}
          <TextInput
            label={t('auth.signUp.name')}
            autoComplete="name"
            required
            error={errors.display_name?.message}
            {...register('display_name')}
          />
          <TextInput
            label={t('auth.signUp.email')}
            type="email"
            autoComplete="email"
            required
            readOnly={fixedEmail !== undefined}
            variant={fixedEmail === undefined ? 'default' : 'filled'}
            description={fixedEmail === undefined ? undefined : t('auth.signUp.fixedEmail')}
            error={
              errors.email?.message &&
              (emailTaken ? (
                <>
                  {errors.email.message}{' '}
                  <Anchor component={Link} to={signInTo} size="xs">
                    {t('auth.signUp.signInLink')}
                  </Anchor>
                </>
              ) : (
                errors.email.message
              ))
            }
            {...register('email', { onChange: () => setEmailTaken(false) })}
          />
          <NewPasswordFields
            label={t('auth.signUp.password')}
            password={{ input: register('password'), error: errors.password?.message }}
            confirm={{ input: register('confirm'), error: errors.confirm?.message }}
          />
          <Button type="submit" loading={pending} disabled={pending || retryIn > 0} fullWidth>
            {t('auth.signUp.submit')}
          </Button>
        </Stack>
      </form>
    </>
  );
}
