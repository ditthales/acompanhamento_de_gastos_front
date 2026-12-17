import { Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { ProfileForm } from '../components/ProfileForm';
import { SettingsSection } from '../components/SettingsSection';
import { SignOutEverywhere } from '../components/SignOutEverywhere';
import { useMe } from '../hooks/useMe';

/**
 * `/configuracoes` (FE-013): Perfil (nome e fuso), Senha e Sessões. A seção Espaço entra com a
 * FE-025.
 */
export function SettingsPage() {
  const me = useMe();
  const [previewName, setPreviewName] = useState<string | null>(null);

  let profile;
  if (me.isError) {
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

  const shownName = (previewName ?? me.data?.display_name ?? '').trim();

  return (
    <Stack gap={0}>
      <Title order={1} size="h2" mb="md">
        {t('settings.title')}
      </Title>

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

      <SettingsSection
        title={t('settings.password.title')}
        description={t('settings.password.description')}
      >
        <ChangePasswordForm />
      </SettingsSection>

      <SettingsSection
        title={t('settings.sessions.title')}
        description={t('settings.sessions.description')}
      >
        <SignOutEverywhere />
      </SettingsSection>
    </Stack>
  );
}
