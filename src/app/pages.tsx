import { Anchor, Button, Center, Container, Loader, Stack, Text, Title } from '@mantine/core';
import { Link, Navigate, useLocation } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useCan } from '@/features/auth/guards';
import { useDebtsOnly } from '@/features/debts/hooks/useDebts';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';

/**
 * `/` (FE-004): abre o ciclo atual. Sem ciclo nenhum → onboarding (`/bem-vindo`, FE-014); com
 * ciclos mas nenhum atual → `/ciclos`. Quem foi convidado não passa pelo primeiro acesso do espaço de
 * outra pessoa (FE-142), e quem só vê o que deve vai para a conta (FE-143).
 *
 * O que vier depois do `?` e o estado da navegação seguem para o ciclo: `/?dialog=lancamento` é o atalho do
 * ícone, que não sabe qual é o ciclo atual (FE-155). `section` é uma tela dentro dele, como `lancamentos`.
 */
export function HomeRedirect({ section }: { section?: string }) {
  const location = useLocation();
  const search = location.search;
  const state = location.state as unknown;
  const workspace = useWorkspace();
  const isOwner = useCan('owner', { evenOffline: true });
  const debtsOnly = useDebtsOnly();
  if (workspace.isLoadingError) {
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
  if (!workspace.data || debtsOnly === undefined) {
    return (
      <Center mih="100dvh" role="status" aria-live="polite">
        <Loader aria-label={t('app.loading')} />
      </Center>
    );
  }
  if (debtsOnly) return <Navigate to="/o-que-devo" replace />;
  const { open_cycle_id, cycles_count } = workspace.data;
  if (open_cycle_id)
    return (
      <Navigate
        to={{
          pathname: `/ciclos/${encodeURIComponent(open_cycle_id)}${section ? `/${section}` : ''}`,
          search,
        }}
        state={state}
        replace
      />
    );
  if (cycles_count === 0 && isOwner) return <Navigate to="/bem-vindo" replace />;
  return <Navigate to={{ pathname: '/ciclos', search }} state={state} replace />;
}

/** Enquanto o chunk da primeira tela chega (#42): rotas carregadas sob demanda. */
export function RouteFallback() {
  return (
    <Center mih="100dvh" role="status" aria-live="polite">
      <Loader aria-label={t('app.loading')} />
    </Center>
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
