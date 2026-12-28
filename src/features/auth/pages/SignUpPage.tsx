import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Loader, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { t } from '@/i18n/pt-BR';
import { useHashSecret } from '@/lib/hash-secret';
import { AuthFrame, AuthLink } from '../components/AuthFrame';
import { SignUpForm } from '../components/SignUpForm';
import { useRegistrationMode } from '../hooks/useRegistrationMode';
import { inviteSchema, readInvite, type InviteValues } from '../schemas';
import { useSession } from '../session';
import { addAccountPath, firstName } from '../switch-account';

/**
 * `/cadastro` (FE-010, FE-111): o modo do cadastro (BE-145) decide o que aparece. O link do convite
 * (`#convite=…`) abre direto o formulário. Sem conseguir ler o modo, também: o servidor decide.
 */
export function SignUpPage() {
  const registration = useRegistrationMode();
  const { user } = useSession();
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
        signInTo={user ? addAccountPath() : undefined}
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
  const { user } = useSession();
  return (
    <>
      <AuthLink to={user ? addAccountPath() : '/entrar'}>{t('auth.signUp.hasAccount')}</AuthLink>
      {user && (
        <AuthLink to="/">
          {t('accountsHere.backTo', { name: firstName(user.display_name) })}
        </AuthLink>
      )}
    </>
  );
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
