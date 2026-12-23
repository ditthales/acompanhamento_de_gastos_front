import { Button, Code, Container, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useRouteError } from 'react-router';
import { isApiError } from '@/api/errors';
import { t, type MessageKey } from '@/i18n/pt-BR';
import { useOffline } from '@/lib/useOffline';
import { canReload, isChunkError, reloadOnce } from './chunk-reload';
import { RouteFallback } from './pages';

/** Recarrega a página. Separado para os testes trocarem: o jsdom não recarrega. */
export const browser = { reload: () => window.location.reload() };

function ErrorMessage({
  title,
  description,
  fullPage,
  detail,
  action,
}: {
  title: MessageKey;
  description: MessageKey;
  fullPage: boolean;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Stack gap="md" align="flex-start">
      <Stack gap={4} role="alert">
        <Title order={fullPage ? 1 : 2} size="h2">
          {t(title)}
        </Title>
        <Text c="dimmed">{t(description)}</Text>
      </Stack>
      {detail}
      <Group gap="sm">
        {action}
        {/* Fora do layout, o app é que pode estar com problema: abre o painel do zero. */}
        <Button variant="default" component={Link} to="/" reloadDocument={fullPage}>
          {t('errors.screen.home')}
        </Button>
      </Group>
    </Stack>
  );
}

/**
 * Chunk que não carregou. A essa altura a URL já é a da tela pedida, então recarregar abre a tela
 * certa. Sem internet não recarrega, porque o navegador trocaria o app pela página de erro dele.
 */
function ChunkError({ fullPage }: { fullPage: boolean }) {
  const offline = useOffline();
  const [automatic] = useState(canReload);
  useEffect(() => {
    if (automatic && !offline) reloadOnce(browser.reload);
  }, [automatic, offline]);

  if (offline) {
    return (
      <ErrorMessage
        fullPage={fullPage}
        title="errors.screen.offlineTitle"
        description="errors.screen.offlineDescription"
      />
    );
  }
  if (automatic) return <RouteFallback />;
  return (
    <ErrorMessage
      fullPage={fullPage}
      title="errors.screen.updateTitle"
      description="errors.screen.updateDescription"
      action={<Button onClick={() => browser.reload()}>{t('errors.screen.update')}</Button>}
    />
  );
}

function RouteError({ fullPage }: { fullPage: boolean }) {
  const error = useRouteError();
  const navigate = useNavigate();
  const location = useLocation();
  if (isChunkError(error)) return <ChunkError key={location.key} fullPage={fullPage} />;

  const requestId = isApiError(error) ? error.requestId : undefined;
  const stack = import.meta.env.DEV && error instanceof Error ? error.stack : undefined;
  return (
    <ErrorMessage
      fullPage={fullPage}
      title="errors.screen.title"
      description="errors.screen.description"
      detail={
        <>
          {requestId && (
            <Text size="sm" c="dimmed">
              {t('apiErrors.supportCode', { requestId })}
            </Text>
          )}
          {stack && (
            <Code block w="100%" mah={240} style={{ overflow: 'auto' }} tabIndex={0}>
              {stack}
            </Code>
          )}
        </>
      }
      action={
        // Navegar para a própria URL limpa o erro e monta a tela de novo.
        <Button
          onClick={() =>
            void navigate(location, { replace: true, state: location.state as unknown })
          }
        >
          {t('actions.retry')}
        </Button>
      }
    />
  );
}

/** Erro numa tela (FE-104): aparece no lugar dela, com o menu funcionando. */
export function PageErrorBoundary() {
  return <RouteError fullPage={false} />;
}

/** Erro no próprio layout, ou nas telas sem menu: ocupa a tela inteira. */
export function AppErrorBoundary() {
  return (
    <Container size={420} py="xl" component="main">
      <RouteError fullPage />
    </Container>
  );
}
