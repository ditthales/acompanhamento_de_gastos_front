import { Alert, Anchor, Button, Center, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, Outlet, useParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { Can } from '@/features/auth/guards';
import { useDemoRecovery } from '@/features/demo/use-demo-recovery';
import { t } from '@/i18n/pt-BR';
import { useCycle } from './api';
import { CycleStatusDialog } from './components/CycleStatusDialog';
import type { CycleDetail } from './types';

/** Faixa de ciclo fechado, com "Reabrir" (BE-057, confirmação de FE-032) para quem pode editar. */
function ClosedCycleBanner({ cycle }: { cycle: CycleDetail }) {
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <Alert color="gray" variant="light" role="status" mb="md">
        <Group justify="space-between" gap="sm">
          <Text fw={500} size="sm">
            {t('cycles.closedBanner')}
          </Text>
          <Can role="editor">
            <Button size="xs" variant="default" onClick={() => setConfirming(true)}>
              {t('cycles.reopen.action')}
            </Button>
          </Can>
        </Group>
      </Alert>
      <CycleStatusDialog
        request={confirming ? { action: 'reopen', cycle } : null}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

/**
 * Elemento de `/ciclos/:cycleId`: espera o ciclo carregar, mostra "não encontrado" ou a faixa
 * de somente leitura do ciclo fechado, e então a sub-tela (painel ou lançamentos). Na demonstração, o
 * ciclo que sumiu leva ao atual (FE-148).
 */
export function CycleOutlet() {
  const { cycleId } = useParams();
  const query = useCycle(cycleId);
  const cycle = query.data;

  const notFound = isApiError(query.error) && query.error.status === 404;
  const recovering = useDemoRecovery({ notFound, loaded: !!cycle && !query.error });

  if (query.error && !recovering) {
    return (
      <Stack gap="xs">
        <Title order={2}>{notFound ? t('cycles.notFound') : errorMessage(query.error)}</Title>
        <Anchor component={Link} to="/ciclos">
          {t('cycles.backToCycles')}
        </Anchor>
      </Stack>
    );
  }
  if (recovering || !cycle || !cycleId) {
    return (
      <Center py="xl" role="status">
        <Loader aria-label={t('app.loading')} />
      </Center>
    );
  }
  return (
    <>
      {cycle.status === 'closed' && <ClosedCycleBanner cycle={cycle} />}
      <Outlet />
    </>
  );
}
