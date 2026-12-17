import { Anchor, Button, Center, Container, Loader, Stack, Text, Title } from '@mantine/core';
import { Link, Navigate } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useWorkspace } from '@/features/workspace/api';
import { t, type MessageKey } from '@/i18n/pt-BR';

/**
 * `/` (FE-004): abre o ciclo atual. Sem ciclo nenhum → onboarding (`/bem-vindo`, FE-014); com
 * ciclos mas nenhum atual → `/ciclos`.
 */
export function HomeRedirect() {
  const workspace = useWorkspace();
  if (workspace.isError) {
    return (
      <Container size="xs" py="xl">
        <Stack gap="sm" align="flex-start">
          <Text role="alert">{errorMessage(workspace.error)}</Text>
          <Button variant="default" onClick={() => void workspace.refetch()}>
            {t('actions.retry')}
          </Button>
        </Stack>
      </Container>
    );
  }
  if (!workspace.data) {
    return (
      <Center mih="100dvh" role="status" aria-live="polite">
        <Loader aria-label={t('app.loading')} />
      </Center>
    );
  }
  const { open_cycle_id, cycles_count } = workspace.data;
  if (open_cycle_id)
    return <Navigate to={`/ciclos/${encodeURIComponent(open_cycle_id)}`} replace />;
  return <Navigate to={cycles_count === 0 ? '/bem-vindo' : '/ciclos'} replace />;
}

/** Lugar de uma tela que chega numa issue seguinte. */
export function PlaceholderPage({ title }: { title: MessageKey }) {
  return (
    <Stack gap="xs">
      <Title order={2}>{t(title)}</Title>
      <Text c="dimmed">{t('pages.comingSoon')}</Text>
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

/**
 * `/bem-vindo` provisória (decidido em 15/12/2026): o cadastro (FE-010) cai aqui até o primeiro
 * acesso (FE-014) chegar, com um link para `/ciclos`.
 */
export function WelcomePlaceholderPage() {
  return (
    <Container size="xs" py="xl">
      <Stack gap="xs" align="flex-start">
        <Title order={1}>{t('pages.welcome')}</Title>
        <Text c="dimmed">{t('auth.welcome.body')}</Text>
        <Anchor component={Link} to="/ciclos">
          {t('auth.welcome.goToCycles')}
        </Anchor>
      </Stack>
    </Container>
  );
}

/** Lugar de `/entrar` (FE-011) até a tela chegar. */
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
