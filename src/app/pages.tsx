import { Anchor, Container, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { t } from '@/i18n/pt-BR';

export function HomePage() {
  return (
    <Stack gap="xs">
      <Title order={2}>{t('home.title')}</Title>
      <Text c="dimmed">{t('home.description')}</Text>
    </Stack>
  );
}

export function NotFoundPage() {
  return (
    <Stack gap="xs">
      <Title order={2}>{t('errors.notFound')}</Title>
      <Anchor component={Link} to="/">
        {t('errors.backToHome')}
      </Anchor>
    </Stack>
  );
}

/** Lugar de `/entrar` (FE-011) e `/cadastro` (FE-010) até as telas chegarem. */
export function AuthPlaceholderPage({ title }: { title: string }) {
  return (
    <Container size="xs" py="xl">
      <Stack gap="xs">
        <Title order={1}>{title}</Title>
        <Text c="dimmed">{t('auth.comingSoon')}</Text>
      </Stack>
    </Container>
  );
}
