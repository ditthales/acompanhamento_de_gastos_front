import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Anchor,
  Button,
  Divider,
  Loader,
  PasswordInput,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useId, useState } from 'react';
import { IconFingerprint } from '@tabler/icons-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { usePasskeySignIn } from '@/features/passkeys/hooks/usePasskeySignIn';
import { maker } from '@/features/passkeys/lib/device';
import { chosenAccount } from '../account-choice';
import { AccountChooser } from '../components/AccountChooser';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import { useDeviceAccounts } from '../hooks/useDeviceAccounts';
import { useLogin } from '../hooks/useLogin';
import { useRegistrationMode } from '../hooks/useRegistrationMode';
import { loginSchema, type LoginBody, type SignInNotice } from '../schemas';
import { portableNext } from '../next';
import { useSession } from '../session';
import { addAccountPath, firstName } from '../switch-account';

/**
 * `/entrar` (FE-011): e-mail e senha (BE-012). Depois do login o `RequireAnonymous` leva ao `next`
 * (se veio de uma rota protegida) ou a `/`. Erro de credencial tem uma mensagem só, que não diz se
 * o e-mail existe. Com biometria, a chave de acesso vem antes do formulário (FE-160).
 *
 * Com contas ainda logadas neste aparelho, começa por elas (FE-173). `?adicionar=1` abre com uma conta
 * aberta, para entrar com outra.
 */
export function SignInPage() {
  const login = useLogin();
  const registration = useRegistrationMode();
  // Sem saber o modo, mostra: o cadastro explica (FE-111).
  const canSignUp = registration.isError || registration.data === 'open';
  const { pendingLogout, user } = useSession();
  const next = portableNext(useSearchParams()[0].get('next'));
  const onDevice = useDeviceAccounts();
  // Do menu, as outras contas acabaram de aparecer; de um pedido de agente ou convite, não.
  const others = user && next === '/' ? [] : (onDevice.data ?? []).filter((a) => a.id !== user?.id);
  /** Só espera a lista quem já teve conta aberta aqui: para os outros, ela é sempre vazia. */
  const waiting = onDevice.isPending && !user && chosenAccount() !== null;
  const state = useLocation().state as Partial<SignInNotice> | null;
  const passwordReset = state?.notice === 'password-reset';
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [retryIn, startRetry] = useCountdown();

  const {
    register,
    control,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors },
  } = useForm<LoginBody>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: state?.email ?? '', password: '' },
  });

  // Vai no estado da navegação, e não na URL, para `/esqueci-a-senha` já abrir preenchido.
  const email = useWatch({ control, name: 'email' });

  const onSubmit = handleSubmit(async (body) => {
    setFormError(null);
    try {
      await login.mutateAsync(body);
    } catch (error) {
      if (isApiError(error) && error.code === 'RATE_LIMITED') {
        startRetry(error.retryAfter);
        return;
      }
      if (isApiError(error) && error.code === 'INVALID_CREDENTIALS') {
        // Mantém o e-mail, limpa a senha e devolve o foco a ela.
        setFormError(t('auth.signIn.invalidCredentials'));
        resetField('password');
        setFocus('password');
        return;
      }
      setFormError(errorMessage(error));
    }
  });

  // O `PasswordInput` do Mantine não liga o erro ao campo (`aria-invalid`, `aria-describedby`).
  const ids = useId();
  const passwordErrorId = `${ids}-password-error`;
  const blocked = retryIn > 0;
  const passkey = usePasskeySignIn({
    // A sugestão da chave precisa do campo de e-mail na tela.
    paused: login.isPending || blocked || waiting,
    // O limite da chave é outro no servidor: a senha continua valendo.
    onError: (error) =>
      setFormError(
        errorMessage(error, { codes: { INVALID_PASSKEY: t('auth.signIn.invalidPasskey') } }),
      ),
  });
  const pending = login.isPending || passkey.pending;

  const title = () => {
    if (user) return t(next === '/' ? 'accountsHere.addTitle' : 'accountsHere.useOther');
    return t(others.length > 0 ? 'accountsHere.continueAs' : 'auth.signInTitle');
  };
  const subtitle = () => {
    if (user) return t('accountsHere.addSubtitle', { name: firstName(user.display_name) });
    if (others.length > 0 || passkey.support.biometrics) return undefined;
    return t('auth.signIn.subtitle');
  };
  return (
    <AuthFrame title={title()} subtitle={subtitle()}>
      {state?.again !== undefined && !formError && (
        <Alert color="yellow" role="status">
          {state.again
            ? t('accountsHere.again', { name: state.again })
            : t('accountsHere.againUnnamed')}
        </Alert>
      )}
      {passwordReset && !formError && (
        <Alert color="teal" role="status">
          {t('auth.signIn.passwordReset')}
        </Alert>
      )}
      {pendingLogout && (
        <Alert color="gray" role="status">
          {t('auth.signIn.pendingLogout')}
        </Alert>
      )}
      {blocked && (
        <Alert color="yellow" role="alert" title={t('auth.signIn.rateLimited')}>
          {/* A contagem muda a cada segundo: fora da região viva, para o leitor de tela não repetir. */}
          <span aria-live="off">
            {t('auth.signIn.retryIn', { time: formatCountdown(retryIn) })}
          </span>
        </Alert>
      )}
      {formError && !blocked && (
        <Alert color="red" role="alert">
          {formError}
        </Alert>
      )}

      {waiting ? (
        <Loader size="sm" aria-hidden="true" />
      ) : (
        <>
          {others.length > 0 && (
            <>
              <AccountChooser accounts={others} label={t('accountsHere.continueAs')} next={next} />
              <Divider label={t('accountsHere.orOther')} />
            </>
          )}

          {passkey.support.biometrics && (
            <>
              <Button
                size="md"
                leftSection={<IconFingerprint size={20} stroke={1.6} aria-hidden="true" />}
                loading={passkey.pending}
                disabled={pending || blocked}
                onClick={() => {
                  setFormError(null);
                  passkey.signIn();
                }}
              >
                {t(`passkeys.title.${maker()}`)}
              </Button>
              <Divider label={t('auth.signIn.orPassword')} />
            </>
          )}

          {/* `method="post"`: se o JavaScript falhar, a senha não vai para a URL como GET. */}
          <form
            method="post"
            noValidate
            aria-label={t('auth.signInTitle')}
            onSubmit={(event) => void onSubmit(event)}
          >
            <Stack gap="md">
              <TextInput
                label={t('auth.signIn.email')}
                type="email"
                autoComplete={passkey.support.autofill ? 'username webauthn' : 'email'}
                required
                error={errors.email?.message}
                {...register('email')}
              />
              <PasswordInput
                label={t('auth.signIn.password')}
                autoComplete="current-password"
                required
                visible={visible}
                onVisibilityChange={setVisible}
                visibilityToggleFocusable
                visibilityToggleButtonProps={{
                  'aria-label': t('auth.signIn.showPassword'),
                  'aria-pressed': visible,
                }}
                aria-invalid={Boolean(errors.password) || undefined}
                aria-describedby={errors.password ? passwordErrorId : undefined}
                errorProps={{ id: passwordErrorId }}
                error={errors.password?.message}
                {...register('password')}
              />
              <Anchor component={Link} to="/esqueci-a-senha" state={{ email }} size="sm" ta="end">
                {t('auth.signIn.forgot')}
              </Anchor>
              <Button
                type="submit"
                // Uma ação principal por vez: com a chave, ela é o botão de cima.
                variant={passkey.support.biometrics ? 'default' : 'filled'}
                loading={login.isPending}
                disabled={pending || blocked}
                fullWidth
              >
                {t('auth.signIn.submit')}
              </Button>
            </Stack>
          </form>

          {canSignUp && (
            <Text ta="center" size="sm">
              {t('auth.signIn.noAccount')}{' '}
              <Anchor component={Link} to={user ? addAccountPath('/cadastro') : '/cadastro'}>
                {t('auth.signIn.signUpLink')}
              </Anchor>
            </Text>
          )}
          {user && (
            <AuthLink to={next}>
              {t('accountsHere.backTo', { name: firstName(user.display_name) })}
            </AuthLink>
          )}
        </>
      )}
    </AuthFrame>
  );
}
