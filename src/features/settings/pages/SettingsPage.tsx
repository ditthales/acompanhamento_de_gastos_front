import { Badge, Box, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconHistory, IconRobot, IconUsersGroup } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { Can } from '@/features/auth/guards';
import { useDebtsOnly } from '@/features/debts/hooks/useDebts';
import { DemoNotice } from '@/features/demo/DemoNotice';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { NotificationSettings } from '@/features/notifications/components/NotificationSettings';
import { useNotificationDevice } from '@/features/notifications/hooks/useNotifications';
import { PasskeySection } from '@/features/passkeys/components/PasskeySection';
import { t } from '@/i18n/pt-BR';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { DeleteAccount } from '../components/DeleteAccount';
import { ExportData } from '../components/ExportData';
import { InstallApp } from '../components/InstallApp';
import { ProfileForm } from '../components/ProfileForm';
import { SettingsSection } from '../components/SettingsSection';
import { SignOutEverywhere } from '../components/SignOutEverywhere';
import { WorkspaceForm } from '../components/WorkspaceForm';
import { useMe } from '../hooks/useMe';
import { useWorkspace } from '@/features/workspace/api';
import { WorkspacesSection } from '@/features/workspace/components/WorkspacesSection';

/**
 * `/configuracoes`: Perfil (nome e fuso, FE-013), Espaço (nome e moeda do workspace, FE-025), Seus
 * espaços (criar, padrão e arquivar, FE-140), Membros (FE-141),
 * Agentes de IA (FE-122), App no celular (FE-154), Notificações (FE-158), Senha (FE-013), Chaves de acesso (FE-160), Sessões (FE-013), Histórico (FE-130), Seus dados e Excluir a conta
 * (FE-114). Na conta de demonstração, o que é da conta vira uma frase; o que é do espaço continua
 * (FE-148).
 */
export function SettingsPage() {
  const isDemo = useIsDemo();
  // O espaço próprio, vazio, não aparece para quem só vê o que deve (FE-143).
  const showsWorkspace = useDebtsOnly() !== true;
  const me = useMe({ enabled: !isDemo });
  const [previewName, setPreviewName] = useState<string | null>(null);

  let profile;
  // Com os dados na tela, uma nova busca que falha não apaga o que foi digitado.
  if (me.isError && !me.data) {
    profile = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('settings.profile.loadError')} {errorMessage(me.error)}
        </Text>
        <Button variant="default" onClick={() => void me.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!me.data) {
    profile = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  } else {
    profile = <ProfileForm me={me.data} onNameChange={setPreviewName} />;
  }

  const workspace = useWorkspace();
  let space;
  if (workspace.isLoadingError) {
    space = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('settings.workspace.loadError')} {errorMessage(workspace.error)}
        </Text>
        <Button variant="default" onClick={() => void workspace.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!workspace.data) {
    space = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  } else {
    space = <WorkspaceForm workspace={workspace.data} />;
  }
  const role = workspace.data?.role;
  const { state: device, publicKey } = useNotificationDevice();

  const shownName = (previewName ?? me.data?.display_name ?? '').trim();

  return (
    <Stack gap={0}>
      <Title order={1} size="h2" mb="md">
        {t('settings.title')}
      </Title>

      {isDemo ? (
        <Box mb="xl">
          <DemoNotice />
        </Box>
      ) : (
        <SettingsSection
          title={t('settings.profile.title')}
          description={t('settings.profile.description')}
          aside={
            shownName && (
              <Group gap={8} mt={4} wrap="nowrap">
                <Text size="xs" c="dimmed">
                  {t('settings.profile.asSelf')}
                </Text>
                <Badge variant="light" radius="sm" tt="none" fw={500} maw={200}>
                  {t('components.personPicker.self', { name: shownName })}
                </Badge>
              </Group>
            )
          }
        >
          {profile}
        </SettingsSection>
      )}

      {showsWorkspace && (
        <>
          <SettingsSection
            title={t('settings.workspace.title')}
            description={t('settings.workspace.description')}
            aside={
              role && (
                <Group gap={8} mt={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    {t('settings.workspace.yourRole')}
                  </Text>
                  <Badge
                    variant={role === 'owner' ? 'light' : 'outline'}
                    color={role === 'owner' ? undefined : 'gray'}
                    radius="sm"
                    tt="none"
                    fw={500}
                  >
                    {t(`settings.workspace.roles.${role}`)}
                  </Badge>
                </Group>
              )
            }
          >
            {space}
          </SettingsSection>

          {!isDemo && (
            <SettingsSection
              title={t('members.title')}
              description={t('members.settingsDescription')}
            >
              <Button
                component={Link}
                to="/configuracoes/membros"
                variant="default"
                leftSection={<IconUsersGroup size={16} stroke={1.6} aria-hidden="true" />}
              >
                {t('members.settingsLink')}
              </Button>
            </SettingsSection>
          )}

          {!isDemo && <WorkspacesSection defaultId={me.data?.default_workspace_id} />}

          {!isDemo && (
            <Can role="editor">
              <SettingsSection
                title={t('agents.title')}
                description={t('agents.settingsDescription')}
              >
                <Button
                  component={Link}
                  to="/configuracoes/agentes"
                  variant="default"
                  leftSection={<IconRobot size={16} stroke={1.6} aria-hidden="true" />}
                >
                  {t('agents.settingsLink')}
                </Button>
              </SettingsSection>
            </Can>
          )}
        </>
      )}

      <SettingsSection
        id="app-no-celular"
        ready={(isDemo || !me.isPending) && (!showsWorkspace || !workspace.isPending)}
        title={t('install.title')}
        description={t('install.description')}
      >
        <InstallApp />
      </SettingsSection>

      {device && device !== 'unsupported' && (
        <SettingsSection
          title={t('notifications.title')}
          description={t('notifications.description')}
        >
          <NotificationSettings state={device} publicKey={publicKey} />
        </SettingsSection>
      )}

      {!isDemo && (
        <>
          <SettingsSection
            title={t('settings.password.title')}
            description={t('settings.password.description')}
          >
            <ChangePasswordForm />
          </SettingsSection>

          <PasskeySection />

          <SettingsSection
            title={t('settings.sessions.title')}
            description={t('settings.sessions.description')}
          >
            <SignOutEverywhere />
          </SettingsSection>
        </>
      )}

      {/* Consultar e levar os dados embora valem num espaço arquivado também. */}
      {showsWorkspace && (
        <Can role="owner" evenArchived>
          <SettingsSection title={t('audit.title')} description={t('audit.settingsDescription')}>
            <Button
              component={Link}
              to="/configuracoes/historico"
              variant="default"
              leftSection={<IconHistory size={16} stroke={1.6} aria-hidden="true" />}
            >
              {t('audit.settingsLink')}
            </Button>
          </SettingsSection>
          <SettingsSection
            title={t('settings.export.title')}
            description={t('settings.export.description')}
          >
            <ExportData />
          </SettingsSection>
        </Can>
      )}

      {!isDemo && (
        <SettingsSection
          title={t('settings.delete.title')}
          description={t('settings.delete.description')}
        >
          <DeleteAccount />
        </SettingsSection>
      )}
    </Stack>
  );
}
