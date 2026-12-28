import { Alert, Button, Center, Loader, Stack, Text, Title } from '@mantine/core';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import { AuthFrame, AuthLink } from '@/features/auth/components/AuthFrame';
import { ServerUnavailable } from '@/features/auth/components/ServerUnavailable';
import { SignUpForm } from '@/features/auth/components/SignUpForm';
import type { SignInNotice } from '@/features/auth/schemas';
import { useDeviceAccounts } from '@/features/auth/hooks/useDeviceAccounts';
import { useSession } from '@/features/auth/session';
import { addAccountPath, firstName, switchAccountPath } from '@/features/auth/switch-account';
import { switchPath } from '@/features/workspace/switch';
import { t } from '@/i18n/pt-BR';
import { formatDate, todayIn } from '@/lib/dates';
import { useAcceptInvitation, useInvitationPreview } from '../api';
import { useInvitationToken, type InvitationLink } from '../invitation-token';
import type { InvitationPreview } from '../types';

const HERE = '/convite';
const SIGN_IN = '/entrar?next=%2Fconvite';
/** Para onde vai quem só vê o que deve (FE-143). */
const DEBTS = '/o-que-devo';

/**
 * `/convite#token=…` (FE-142): do e-mail até o espaço certo, com ou sem conta. Fica fora dos dois
 * guardas: a sessão pode começar ou acabar com a tela aberta, e ela segue daí.
 */
export function AcceptInvitePage() {
  const link = useInvitationToken();
  const { status } = useSession();
  if (status === 'loading') return <Waiting label={t('app.loading')} />;
  if (status === 'unavailable') return <ServerUnavailable />;
  if (!link.token) {
    return (
      <AuthFrame title={t('acceptInvite.missing.title')} subtitle={t('acceptInvite.missing.body')}>
        <OpenApp />
      </AuthFrame>
    );
  }
  return <Invitation key={link.token} token={link.token} link={link} />;
}

function Invitation({ token, link }: { token: string; link: InvitationLink }) {
  const { accepting, keepAccepting, forget } = link;
  const { user } = useSession();
  const navigate = useNavigate();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation(token);
  const accounts = useDeviceAccounts();
  /** Vai criar a conta do convite com outra aberta (FE-173). */
  const [adding, setAdding] = useState(false);
  /** Uma tentativa automática por conta, mesmo com o efeito rodando duas vezes no `StrictMode`. */
  const tried = useRef<string | null>(null);

  const invitation = preview.data;
  const invalid = isInvalid(preview.error);
  const { mutateAsync } = accept;
  const run = useCallback(async () => {
    try {
      const accepted = await mutateAsync();
      forget();
      if (invitation) {
        toast.success(
          accepted.workspace_id
            ? t('acceptInvite.done', { workspace: invitation.workspace_name })
            : t('acceptInvite.donePerson'),
        );
      }
      void navigate(accepted.workspace_id ? switchPath(accepted.workspace_id) : DEBTS, {
        replace: true,
      });
    } catch {
      // A tela mostra o erro da mutação.
    }
    // `forget` só apaga uma chave do navegador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutateAsync, navigate, invitation]);

  // Aceita sozinho quem acabou de entrar ou criar a conta. E quem abre de novo um convite que já
  // aceitou: a consulta diz que ele não vale, mas o servidor reconhece a pessoa.
  const sameEmail = user !== null && invitation?.email.toLowerCase() === user.email.toLowerCase();
  const automatic = user !== null && ((accepting && sameEmail) || invalid);
  useEffect(() => {
    if (!automatic || tried.current === user.id) return;
    tried.current = user.id;
    void run();
  }, [automatic, user, run]);

  if (user && (accept.isPending || accept.isSuccess || (automatic && accept.isIdle))) {
    return <Waiting label={t('acceptInvite.accepting')} />;
  }
  if (invalid || isInvalid(accept.error)) {
    return (
      <AuthFrame
        key="invalid"
        title={t('acceptInvite.invalid.title')}
        subtitle={t('acceptInvite.invalid.body')}
        focusTitle
      >
        {user ? (
          <OpenApp />
        ) : (
          <Button component={Link} to={SIGN_IN} variant="default" fullWidth>
            {t('acceptInvite.invalid.signIn')}
          </Button>
        )}
      </AuthFrame>
    );
  }
  if (preview.isError && !invitation) {
    return (
      <AuthFrame title={t('acceptInvite.error')} subtitle={errorMessage(preview.error)}>
        <Button fullWidth loading={preview.isFetching} onClick={() => void preview.refetch()}>
          {t('actions.retry')}
        </Button>
      </AuthFrame>
    );
  }
  if (!invitation) return <Waiting label={t('acceptInvite.loading')} />;

  const mismatch = !sameEmail || hasCode(accept.error, 'INVITATION_EMAIL_MISMATCH');
  if (user && mismatch && !adding) {
    // Quem recebeu o convite já está logado neste aparelho: é só trocar.
    const here = accounts.data?.find(
      (a) => a.id !== user.id && a.email.toLowerCase() === invitation.email.toLowerCase(),
    );
    return (
      <AuthFrame
        key="mismatch"
        title={t('acceptInvite.mismatch.title')}
        subtitle={t('acceptInvite.mismatch.body', {
          current: user.email,
          email: invitation.email,
        })}
        focusTitle
      >
        {here || invitation.has_account ? (
          <Button
            component={Link}
            to={here ? switchAccountPath(here.id, HERE) : addAccountPath('/entrar', HERE)}
            state={{ email: invitation.email, name: here?.display_name }}
            fullWidth
            onClick={keepAccepting}
          >
            {here
              ? t('acceptInvite.mismatch.switch', { name: firstName(here.display_name) })
              : t('acceptInvite.mismatch.signIn')}
          </Button>
        ) : (
          <Button fullWidth onClick={() => setAdding(true)}>
            {t('acceptInvite.mismatch.signUp')}
          </Button>
        )}
        <AuthLink to="/">{t('acceptInvite.open')}</AuthLink>
      </AuthFrame>
    );
  }

  if (user && !adding) {
    return (
      <Welcome invitation={invitation}>
        {accept.isError && (
          <Alert color="red" role="alert">
            {errorMessage(accept.error)}
          </Alert>
        )}
        <Button fullWidth onClick={() => void run()}>
          {t('acceptInvite.accept')}
        </Button>
        <AuthLink to="/">{t('acceptInvite.later')}</AuthLink>
      </Welcome>
    );
  }
  if (invitation.has_account) {
    return (
      <Welcome invitation={invitation} about>
        <Stack gap="xs">
          <Text size="sm">{t('acceptInvite.hasAccount')}</Text>
          <Button
            component={Link}
            to={SIGN_IN}
            state={{ email: invitation.email } satisfies SignInNotice}
            fullWidth
            onClick={keepAccepting}
          >
            {t('acceptInvite.signIn')}
          </Button>
        </Stack>
      </Welcome>
    );
  }
  return (
    <Welcome invitation={invitation} about>
      <Stack gap="md" onSubmitCapture={keepAccepting}>
        <Title order={2} size="h4">
          {t('acceptInvite.signUpTitle')}
        </Title>
        <SignUpForm
          inviteCode={token}
          email={invitation.email}
          signInTo={user ? addAccountPath('/entrar', HERE) : SIGN_IN}
          onRefused={() => void preview.refetch()}
        />
      </Stack>
    </Welcome>
  );
}

/** Quem convidou, o espaço e o que a pessoa vai ver. */
function Welcome({
  invitation,
  about = false,
  children,
}: {
  invitation: InvitationPreview;
  about?: boolean;
  children: ReactNode;
}) {
  const { inviter_name, workspace_name, access, email, expires_at } = invitation;
  return (
    <AuthFrame
      title={t('acceptInvite.title', { inviter: inviter_name })}
      subtitle={about ? t('acceptInvite.about') : undefined}
    >
      <Stack gap="xs">
        <Text>{t(`acceptInvite.access.${access}`, { workspace: workspace_name })}</Text>
        <Text size="sm" c="dimmed">
          {t('acceptInvite.until', {
            email,
            date: formatDate(todayIn(null, new Date(expires_at))),
          })}
        </Text>
      </Stack>
      {children}
    </AuthFrame>
  );
}

function OpenApp() {
  return (
    <Button component={Link} to="/" variant="default" fullWidth>
      {t('acceptInvite.open')}
    </Button>
  );
}

function Waiting({ label }: { label: string }) {
  return (
    <Center mih="100dvh" role="status">
      <Stack align="center" gap="sm">
        <Loader aria-hidden />
        <Text c="dimmed">{label}</Text>
      </Stack>
    </Center>
  );
}

const hasCode = (error: unknown, code: string) => isApiError(error) && error.code === code;
const isInvalid = (error: unknown) => hasCode(error, 'INVALID_TOKEN');
