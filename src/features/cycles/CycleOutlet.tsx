import {
  Alert,
  Anchor,
  Button,
  Center,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { Link, Outlet, useParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { Can } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { useCycle, useReopenCycle } from './api';

/** Faixa de ciclo fechado, com "Reabrir" (BE-057) para quem pode editar. */
function ClosedCycleBanner({ cycleId }: { cycleId: string }) {
  const [confirming, setConfirming] = useState(false);
  const reopen = useReopenCycle();

  const close = () => {
    setConfirming(false);
    reopen.reset();
  };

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
      <Modal opened={confirming} onClose={close} title={t('cycles.reopen.title')} centered>
        <Stack>
          <Text size="sm">{t('cycles.reopen.body')}</Text>
          {reopen.isError && (
            <Text size="sm" c="red" role="alert">
              {errorMessage(reopen.error)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              {t('actions.cancel')}
            </Button>
            <Button
              loading={reopen.isPending}
              onClick={() => reopen.mutate(cycleId, { onSuccess: close })}
            >
              {t('cycles.reopen.confirm')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

/**
 * Elemento de `/ciclos/:cycleId`: espera o ciclo carregar, mostra "não encontrado" ou a faixa
 * de somente leitura do ciclo fechado, e então a sub-tela (painel ou lançamentos).
 */
export function CycleOutlet() {
  const { cycleId } = useParams();
  const query = useCycle(cycleId);
  const cycle = query.data;

  if (query.error) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return (
      <Stack gap="xs">
        <Title order={2}>{notFound ? t('cycles.notFound') : errorMessage(query.error)}</Title>
        <Anchor component={Link} to="/ciclos">
          {t('cycles.backToCycles')}
        </Anchor>
      </Stack>
    );
  }
  if (!cycle || !cycleId) {
    return (
      <Center py="xl" role="status">
        <Loader aria-label={t('app.loading')} />
      </Center>
    );
  }
  return (
    <>
      {cycle.status === 'closed' && <ClosedCycleBanner cycleId={cycleId} />}
      <Outlet />
    </>
  );
}
