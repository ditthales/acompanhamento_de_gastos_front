import { Alert, Anchor, Button, Center, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { Can } from '@/features/auth/guards';
import type { MeWorkspace } from '@/features/auth/types';
import { useDemoRecovery } from '@/features/demo/use-demo-recovery';
import { t } from '@/i18n/pt-BR';
import { useSession } from '@/features/auth/session';
import { useCycleElsewhere, useWorkspace } from '@/features/workspace/api';
import { useOpenWorkspace } from '@/features/workspace/switch';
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

/** O link é de um ciclo de outro espaço da pessoa (FE-140): diz qual e oferece abrir lá. */
function CycleElsewhere({
  workspace,
  label,
  path,
}: {
  workspace: MeWorkspace;
  label: string;
  path: string;
}) {
  const { workspaces, workspaceId } = useSession();
  const detail = useWorkspace();
  const { open, confirmDialog } = useOpenWorkspace();
  const current = workspaces.find((w) => w.id === workspaceId)?.name ?? detail.data?.name ?? '';

  return (
    <Stack gap="sm" align="flex-start">
      <Title order={2}>{t('workspaces.elsewhere.title')}</Title>
      <Text>
        {t('workspaces.elsewhere.message', { cycle: label, name: workspace.name, current })}
      </Text>
      <Group gap="sm">
        <Button onClick={() => open(workspace.id, path)}>
          {t('workspaces.elsewhere.open', { name: workspace.name })}
        </Button>
        <Button component={Link} to="/ciclos" variant="default">
          {t('cycles.backToCycles')}
        </Button>
      </Group>
      {confirmDialog}
    </Stack>
  );
}

/**
 * Elemento de `/ciclos/:cycleId`: espera o ciclo carregar, mostra "não encontrado" ou a faixa
 * de somente leitura do ciclo fechado, e então a sub-tela (painel ou lançamentos). Na demonstração, o
 * ciclo que sumiu leva ao atual (FE-148).
 */
export function CycleOutlet() {
  const { cycleId } = useParams();
  const { pathname, search } = useLocation();
  const query = useCycle(cycleId);
  const cycle = query.data;

  const notFound = isApiError(query.error) && query.error.status === 404;
  const recovering = useDemoRecovery({ notFound, loaded: !!cycle && !query.error });

  const elsewhere = useCycleElsewhere(cycleId, notFound && !recovering);

  if (elsewhere.workspace && cycleId) {
    return (
      <CycleElsewhere
        workspace={elsewhere.workspace}
        label={elsewhere.label ?? ''}
        path={pathname + search}
      />
    );
  }
  if (query.error && !recovering && !elsewhere.isPending) {
    return (
      <Stack gap="xs">
        <Title order={2}>{notFound ? t('cycles.notFound') : errorMessage(query.error)}</Title>
        <Anchor component={Link} to="/ciclos">
          {t('cycles.backToCycles')}
        </Anchor>
      </Stack>
    );
  }
  if (recovering || elsewhere.isPending || !cycle || !cycleId) {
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
