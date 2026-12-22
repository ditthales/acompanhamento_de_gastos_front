import { Alert, Anchor, Center, Loader, Modal, Stack, Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { useCloseCycle, useCycle, useOpenCycle, useReopenCycle } from '../api';
import type { Cycle } from '../types';
import { ClosePreview } from './CarryoverList';

export type CycleStatusAction = 'open' | 'close' | 'reopen';

export interface CycleStatusRequest {
  action: CycleStatusAction;
  cycle: Pick<Cycle, 'id' | 'label'>;
}

/**
 * Confirmações de status do ciclo (FE-032), usadas pela lista (FE-030) e pela faixa de ciclo
 * fechado (FE-004):
 * - Tornar atual: avisa que o atual será fechado, com os mesmos blocos de fechar, e envia
 *   `close_current: true`;
 * - Fechar: primeiro `?dry_run=true`; mostra o que passa para o ciclo seguinte e o que fica
 *   pendente (FE-082) antes de confirmar;
 * - Reabrir: explica que o ciclo volta a aceitar edições e que o que passou volta. Se o ciclo
 *   que recebeu já fechou, mostra qual reabrir primeiro.
 */
export function CycleStatusDialog({
  request,
  onClose,
}: {
  request: CycleStatusRequest | null;
  onClose: () => void;
}) {
  if (!request) return null;
  const key = `${request.action}-${request.cycle.id}`;
  if (request.action === 'open') return <OpenDialog key={key} {...request} onClose={onClose} />;
  if (request.action === 'close') return <CloseDialog key={key} {...request} onClose={onClose} />;
  return <ReopenDialog key={key} {...request} onClose={onClose} />;
}

type DialogProps = CycleStatusRequest & { onClose: () => void };

/**
 * Confere, com `?dry_run=true`, o que passa e o que fica pendente ao fechar o ciclo, sem fechar
 * nada. Se a conferência falhar, avisa e sai do diálogo. `null` não confere.
 */
function useClosePreview(cycleId: string | null, onClose: () => void) {
  const { mutate, data } = useCloseCycle();
  // Quem chama costuma passar `onClose` novo a cada render: a conferência não pode repetir.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (cycleId === null) return;
    mutate(
      { id: cycleId, dryRun: true },
      {
        onError: (error) => {
          toast.error(errorMessage(error));
          onCloseRef.current();
        },
      },
    );
  }, [cycleId, mutate]);
  return data;
}

function CheckingDialog({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <Modal opened onClose={onClose} title={title} centered withCloseButton={false}>
      <Center py="md">
        <Stack align="center" gap="xs" role="status">
          <Loader size="sm" aria-hidden="true" />
          <Text size="sm" c="dimmed">
            {t('cycles.status.close.checking')}
          </Text>
        </Stack>
      </Center>
    </Modal>
  );
}

function OpenDialog({ cycle, onClose }: DialogProps) {
  const workspace = useWorkspace();
  const openId = workspace.data?.open_cycle_id ?? null;
  const closingId = openId !== cycle.id ? openId : null;
  const preview = useClosePreview(closingId, onClose);
  const open = useOpenCycle();

  const confirm = () =>
    open.mutate(cycle.id, {
      onSuccess: () => {
        toast.success(t('cycles.status.makeCurrent.done', { label: cycle.label }));
        onClose();
      },
      onError: (error) => {
        toast.error(errorMessage(error));
        onClose();
      },
    });

  const title = t('cycles.status.makeCurrent.title', { label: cycle.label });
  if (workspace.isPending || (closingId !== null && !preview)) {
    return <CheckingDialog title={title} onClose={onClose} />;
  }

  return (
    <ConfirmDialog
      opened
      danger={false}
      title={title}
      message={
        preview ? (
          <Stack gap="sm">
            <Text size="sm">
              {t('cycles.status.makeCurrent.closesCurrent', { current: preview.cycle.label })}
            </Text>
            <ClosePreview label={preview.cycle.label} preview={preview} />
          </Stack>
        ) : (
          t('cycles.status.makeCurrent.body', { label: cycle.label })
        )
      }
      confirmLabel={t('cycles.status.makeCurrent.confirm')}
      loading={open.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}

function CloseDialog({ cycle, onClose }: DialogProps) {
  const preview = useClosePreview(cycle.id, onClose);
  const close = useCloseCycle();
  const title = t('cycles.status.close.title', { label: cycle.label });

  if (!preview) return <CheckingDialog title={title} onClose={onClose} />;

  const hasPending = preview.pending_items.length > 0;
  const confirm = () =>
    close.mutate(
      { id: cycle.id },
      {
        onSuccess: () => {
          toast.success(t('cycles.status.close.done', { label: cycle.label }));
          onClose();
        },
        onError: (error) => {
          toast.error(errorMessage(error));
          onClose();
        },
      },
    );

  return (
    <ConfirmDialog
      opened
      danger={false}
      title={title}
      message={
        <Stack gap="sm">
          <ClosePreview label={cycle.label} preview={preview} />
          <Text size="sm">
            {hasPending ? t('cycles.status.close.pendingOutro') : t('cycles.status.close.body')}
          </Text>
        </Stack>
      }
      confirmLabel={
        hasPending ? t('cycles.status.close.confirmAnyway') : t('cycles.status.close.confirm')
      }
      loading={close.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}

/** O ciclo que recebeu os saldos e já fechou, no `422 carryover_in_closed_cycle` (BE-113). */
function blockingCycleId(error: unknown): string | null {
  if (!isApiError(error)) return null;
  const detail = error.details.find((d) => d.issue === 'carryover_in_closed_cycle');
  return typeof detail?.cycle_id === 'string' ? detail.cycle_id : null;
}

function ReopenDialog({ cycle, onClose }: DialogProps) {
  const reopen = useReopenCycle();
  const blockedBy = blockingCycleId(reopen.error);
  const blocking = useCycle(blockedBy);
  const confirm = () =>
    reopen.mutate(cycle.id, {
      onSuccess: () => {
        toast.success(t('cycles.reopen.done', { label: cycle.label }));
        onClose();
      },
      onError: (error) => {
        // O diálogo fica aberto, com o caminho para o ciclo que precisa ser reaberto antes.
        if (blockingCycleId(error)) return;
        toast.error(errorMessage(error));
        onClose();
      },
    });

  return (
    <ConfirmDialog
      opened
      danger={false}
      title={t('cycles.reopen.titleNamed', { label: cycle.label })}
      message={
        <Stack gap="sm">
          <Text size="sm">{t('cycles.reopen.body')}</Text>
          <Text size="sm">{t('cycles.reopen.undoesCarryover')}</Text>
          {blockedBy && (
            <Alert color="orange" role="alert">
              <Text size="sm">{t('cycles.reopen.blocked')}</Text>
              <Anchor
                component={Link}
                to={`/ciclos/${encodeURIComponent(blockedBy)}`}
                size="sm"
                fw={600}
                c="inherit"
                underline="always"
                onClick={onClose}
              >
                {blocking.data
                  ? t('cycles.reopen.reopenFirst', { label: blocking.data.label })
                  : t('cycles.reopen.reopenFirstUnknown')}
              </Anchor>
            </Alert>
          )}
        </Stack>
      }
      confirmLabel={t('cycles.reopen.confirm')}
      confirmDisabled={blockedBy !== null}
      loading={reopen.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}
