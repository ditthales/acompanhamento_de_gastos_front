import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Anchor,
  Button,
  Container,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useSignUp } from '../hooks/useSignUp';
import { signUpSchema, type SignUpData, type SignUpValues } from '../schemas';

/** Segundos de espera quando o `429` não traz `Retry-After`. */
const DEFAULT_RETRY_AFTER = 60;

/** Conta os segundos até poder enviar de novo depois de um `429`. */
function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  return [seconds, setSeconds] as const;
}

/**
 * `/cadastro` (FE-010): cria a conta (BE-011) e leva ao primeiro acesso. O backend já cria o
 * workspace, a pessoa "eu" e as categorias padrão.
 */
export function SignUpPage() {
  const signUp = useSignUp();
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [retryIn, setRetryIn] = useCountdown();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignUpValues, unknown, SignUpData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { display_name: '', email: '', password: '', confirm: '' },
  });

  const onSubmit = handleSubmit(async ({ display_name, email, password }) => {
    setFormError(null);
    setEmailTaken(false);
    try {
      await signUp.mutateAsync({ display_name, email, password });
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
      if (error.code === 'RATE_LIMITED') {
        const seconds = error.retryAfter ?? DEFAULT_RETRY_AFTER;
        setRetryIn(Math.max(1, Math.ceil(seconds)));
        return;
      }
      if (error.code === 'VALIDATION_ERROR' && applyFieldErrors(error, setError) > 0) return;
      setFormError(errorMessage(error));
    }
  });

  // O `PasswordInput` do Mantine não liga o erro ao campo (`aria-invalid`, `aria-describedby`).
  const ids = useId();
  const passwordA11y = (name: 'password' | 'confirm', describedBy?: string) => {
    const errorId = `${ids}-${name}-error`;
    const invalid = Boolean(errors[name]);
    return {
      'aria-invalid': invalid || undefined,
      'aria-describedby':
        [invalid ? errorId : null, describedBy].filter(Boolean).join(' ') || undefined,
      errorProps: { id: errorId },
    };
  };

  const pending = signUp.isPending;
  const toggleProps = {
    'aria-label': t('auth.signUp.showPassword'),
    'aria-pressed': visible,
  };

  return (
    <Container size={420} py="xl" component="main">
      <Stack gap="lg">
        <Stack gap={4}>
          <Title order={1}>{t('auth.signUpTitle')}</Title>
          <Text c="dimmed">{t('auth.signUp.subtitle')}</Text>
        </Stack>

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

        {/* `method="post"`: se o JavaScript falhar, a senha não vai para a URL como GET. */}
        <form
          method="post"
          noValidate
          aria-label={t('auth.signUpTitle')}
          onSubmit={(event) => void onSubmit(event)}
        >
          <Stack gap="md">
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
            <PasswordInput
              label={t('auth.signUp.password')}
              description={t('auth.signUp.passwordHint')}
              autoComplete="new-password"
              required
              visible={visible}
              onVisibilityChange={setVisible}
              visibilityToggleFocusable
              visibilityToggleButtonProps={toggleProps}
              descriptionProps={{ id: `${ids}-password-hint` }}
              {...passwordA11y('password', `${ids}-password-hint`)}
              error={errors.password?.message}
              {...register('password')}
            />
            <PasswordInput
              label={t('auth.signUp.confirm')}
              autoComplete="new-password"
              required
              visible={visible}
              onVisibilityChange={setVisible}
              {...passwordA11y('confirm')}
              error={errors.confirm?.message}
              {...register('confirm')}
            />
            <Button type="submit" loading={pending} disabled={pending || retryIn > 0} fullWidth>
              {t('auth.signUp.submit')}
            </Button>
          </Stack>
        </form>

        <Anchor component={Link} to="/entrar" ta="center">
          {t('auth.signUp.hasAccount')}
        </Anchor>
      </Stack>
    </Container>
  );
}
