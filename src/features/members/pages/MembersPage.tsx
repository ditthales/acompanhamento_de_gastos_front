import { Alert, Anchor, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconArrowLeft, IconMailPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ResendVerificationButton } from '@/features/auth/components/ResendVerificationButton';
import { useSession } from '@/features/auth/session';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { useMe } from '@/features/settings/hooks/useMe';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { useInvitations, useMembers } from '../api';
import { InvitationList } from '../components/InvitationList';
import { InviteDialog } from '../components/InviteDialog';
import { MemberList } from '../components/MemberList';
import classes from '../components/Members.module.css';

/**
 * `/configuracoes/membros` (FE-141): quem tem acesso ao espaço, o que cada um vê e, para o dono, os
 * convites. Quem não é dono só vê a lista e pode sair.
 */
export function MembersPage() {
  const { role, archived } = useSession();
  const isDemo = useIsDemo();
  const name = useWorkspace().data?.name;
  const members = useMembers();
  const isOwner = role === 'owner';
  const locked = isDemo || archived === true;

  let content;
  if (members.data && name !== undefined) {
    content = (
      <>
        <section aria-labelledby="members-title">
          <Group justify="space-between" mb="xs" gap="sm">
            <h2 id="members-title" className={classes.sectionTitle} style={{ margin: 0 }}>
              {t('members.list')}
            </h2>
            {isOwner && !locked && (
              <InviteAction
                workspaceName={name}
                linkedPeople={[...members.data.items, ...members.data.guests].flatMap((m) =>
                  m.person ? [m.person.id] : [],
                )}
              />
            )}
          </Group>
          <MemberList
            members={members.data}
            workspaceName={name}
            isOwner={isOwner}
            locked={locked}
          />
        </section>
        {isOwner && !locked && <Invitations />}
      </>
    );
  } else if (members.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('members.loadError')} {errorMessage(members.error)}
        </Text>
        <Button variant="default" onClick={() => void members.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={60} />
        <Skeleton height={60} />
      </Stack>
    );
  }

  return (
    <Stack gap="xl" className={classes.page}>
      <Stack gap="xs">
        <Anchor component={Link} to="/configuracoes" size="sm" className={classes.back}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('members.back')}
        </Anchor>
        <Title order={1} size="h2">
          {t('members.title')}
        </Title>
        {name !== undefined && <Text>{t('members.intro', { name })}</Text>}
      </Stack>
      {content}
    </Stack>
  );
}

/** Quem convida precisa ter o e-mail confirmado (BE-182): sem isso, o botão dá lugar à explicação. */
function InviteAction(props: { workspaceName: string; linkedPeople: readonly string[] }) {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const unverified = user?.email_verified_at === null;
  // Confirmado em outra aba, a sessão desta ainda não sabe: o `useMe` busca ao voltar para ela.
  const me = useMe({ enabled: unverified }).data;

  if (unverified && !me?.email_verified_at) {
    return (
      <Alert color="yellow" role="status" w="100%">
        <Group justify="space-between" gap="sm">
          <Text size="sm" maw="52ch">
            {t('members.invite.unverified', { email: user.email })}
          </Text>
          <ResendVerificationButton email={user.email} variant="default" size="xs" />
        </Group>
      </Alert>
    );
  }
  return (
    <>
      <Button
        leftSection={<IconMailPlus size={18} stroke={1.6} aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        {t('members.invite.action')}
      </Button>
      {open && <InviteDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Sem convite esperando resposta, a seção não aparece. */
function Invitations() {
  const invitations = useInvitations({ enabled: true });
  if (invitations.isError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('members.invitations.loadError')} {errorMessage(invitations.error)}
        </Text>
        <Button variant="default" onClick={() => void invitations.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!invitations.data?.length) return null;
  return (
    <section aria-labelledby="invitations-title">
      <h2 id="invitations-title" className={classes.sectionTitle}>
        {t('members.invitations.title')}
      </h2>
      <InvitationList invitations={invitations.data} />
    </section>
  );
}
