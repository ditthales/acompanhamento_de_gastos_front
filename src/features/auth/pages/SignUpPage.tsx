import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Anchor, Button, Loader, Stack, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useHashSecret } from '@/lib/hash-secret';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { NewPasswordFields } from '../components/NewPasswordFields';
import { useCountdown } from '../hooks/useCountdown';
import { useRegistrationMode } from '../hooks/useRegistrationMode';
import { useSignUp } from '../hooks/useSignUp';
import {
  inviteSchema,
  readInvite,
  signUpSchema,
  type InviteValues,
  type SignUpData,
  type SignUpValues,
} from '../schemas';

/**
 * `/cadastro` (FE-010, FE-111): o modo do cadastro (BE-145) decide o que aparece. O link do convite
 * (`#convite=…`) abre direto o formulário. Sem conseguir ler o modo, também: o servidor decide.
 */
export function SignUpPage() {
  const registration = useRegistrationMode();
  const [code, setCode] = useHashSecret('convite');
  // Depois de uma recusa, o formulário fica: a releitura do modo não pode levar embora o que foi digitado.
  const [refused, setRefused] = useState(false);
  const mode = registration.data;
  const showForm = refused || Boolean(code);

  if (mode === 'closed') {
    return (
      <AuthFrame title={t('auth.signUpTitle')} subtitle={t('auth.invite.closed')}>
        <SignInLink />
      </AuthFrame>
    );
  }
  if (!showForm && registration.isPending) {
    return (
      <AuthFrame title={t('auth.signUpTitle')}>
        <Loader size="sm" role="status" aria-label={t('app.loading')} />
      </AuthFrame>
    );
  }
  if (!showForm && mode === 'invite') {
    return (
      <AuthFrame title={t('auth.signUpTitle')} subtitle={t('auth.invite.subtitle')}>
        <InviteForm onCode={setCode} />
        <SignInLink />
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title={t('auth.signUpTitle')} subtitle={t('auth.signUp.subtitle')}>
      <SignUpForm
        inviteCode={code}
        onRefused={() => {
          setRefused(true);
          void registration.refetch();
        }}
      />
      <SignInLink />
    </AuthFrame>
  );
}

function SignInLink() {
  return <AuthLink to="/entrar">{t('auth.signUp.hasAccount')}</AuthLink>;
}

function InviteForm({ onCode }: { onCode: (code: string) => void }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<InviteValues>({ resolver: zodResolver(inviteSchema), defaultValues: { code: '' } });
  const onSubmit = handleSubmit(({ code }) => onCode(readInvite(code)));
  return (
    <form method="post" noValidate onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        <TextInput
          label={t('auth.invite.code')}
          description={t('auth.invite.codeHint')}
          autoComplete="off"
          required
          error={errors.code?.message}
          {...register('code')}
        />
        <Button type="submit" fullWidth>
          {t('auth.invite.submit')}
        </Button>
      </Stack>
    </form>
  );
}

/**
 * Cria a conta (BE-011) e leva ao primeiro acesso. O backend já cria o workspace, a pessoa "eu" e as
 * categorias padrão. Convite recusado abre o campo do código aqui mesmo, sem perder o que foi
 * digitado.
 */
function SignUpForm({
  inviteCode,
  onRefused,
}: {
  inviteCode: string | null;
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
    defaultValues: { display_name: '', email: '', password: '', confirm: '', invite_code: '' },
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
        setRefused({ withCode: Boolean(code) });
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
            error={
              errors.email?.message &&
              (emailTaken ? (
                <>
                  {errors.email.message}{' '}
                  <Anchor component={Link} to="/entrar" size="xs">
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
