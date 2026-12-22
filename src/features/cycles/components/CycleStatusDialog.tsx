import { Center, List, Loader, Modal, Stack, Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { useCloseCycle, useCycle, useOpenCycle, useReopenCycle } from '../api';
import type { ClosedCycle, Cycle, PendingItem } from '../types';

export type CycleStatusAction = 'open' | 'close' | 'reopen';

export interface CycleStatusRequest {
  action: CycleStatusAction;
  cycle: Pick<Cycle, 'id' | 'label'>;
}

/**
 * Confirmações de status do ciclo (FE-032), usadas pela lista (FE-030) e pela faixa de ciclo
 * fechado (FE-004):
 * - Tornar atual: avisa que o atual será fechado e envia `close_current: true`;
 * - Fechar: primeiro `?dry_run=true`; com pendentes, lista cada um antes de confirmar;
 * - Reabrir: explica que o ciclo volta a aceitar edições.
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

function OpenDialog({ cycle, onClose }: DialogProps) {
  const workspace = useWorkspace();
  const openId = workspace.data?.open_cycle_id ?? null;
  const current = useCycle(openId && openId !== cycle.id ? openId : null).data;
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

  return (
    <ConfirmDialog
      opened
      danger={false}
      title={t('cycles.status.makeCurrent.title', { label: cycle.label })}
      message={
        current
          ? t('cycles.status.makeCurrent.closesCurrent', { current: current.label })
          : t('cycles.status.makeCurrent.body', { label: cycle.label })
      }
      confirmLabel={t('cycles.status.makeCurrent.confirm')}
      loading={open.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}

function pendingLine(item: PendingItem) {
  const vars = { label: item.label, amount: formatMoney(item.amount_cents) };
  return item.type === 'income'
    ? t('cycles.status.close.pendingIncome', vars)
    : t('cycles.status.close.pendingExpense', vars);
}

/**
 * O saldo das pessoas e o resto das faturas pagas em parte vêm em `carryovers`, não em
 * `pending_items` (BE-113, BE-117). Até a FE-082 separar o que passa do que fica, entram na mesma
 * lista: o que eu devo a alguém é uma despesa (FE-080).
 */
function carryoverLine(item: ClosedCycle['carryovers'][number]) {
  const vars = { label: item.label, amount: formatMoney(Math.abs(item.amount_cents)) };
  if (item.kind === 'statement') return t('cycles.status.close.pendingExpense', vars);
  return item.amount_cents < 0
    ? t('cycles.status.close.pendingPayable', vars)
    : t('cycles.status.close.pendingIncome', vars);
}

/** As linhas do aviso de fechar, na ordem do servidor: receitas primeiro, depois despesas. */
function pendingLines({ pending_items, carryovers }: ClosedCycle) {
  const carried = carryovers.map((item) => ({
    key: item.kind === 'person' ? `person-${item.person_id}` : `account-${item.account_id}`,
    income: item.kind === 'person' && item.amount_cents > 0,
    text: carryoverLine(item),
  }));
  return [
    ...carried.filter((line) => line.income),
    ...pending_items.map((item) => ({
      key: `${item.item_kind}-${item.item_id}`,
      text: pendingLine(item),
    })),
    ...carried.filter((line) => !line.income),
  ];
}

function CloseDialog({ cycle, onClose }: DialogProps) {
  const check = useCloseCycle();
  const close = useCloseCycle();
  const { mutate: runCheck } = check;
  // Quem chama costuma passar `onClose` novo a cada render: a conferência não pode repetir.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Antes de perguntar, confere os pendentes sem fechar nada.
  useEffect(() => {
    runCheck(
      { id: cycle.id, dryRun: true },
      {
        onError: (error) => {
          toast.error(errorMessage(error));
          onCloseRef.current();
        },
      },
    );
  }, [cycle.id, runCheck]);

  const title = t('cycles.status.close.title', { label: cycle.label });

  if (!check.data) {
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

  const pending = pendingLines(check.data);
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
        pending.length === 0 ? (
          t('cycles.status.close.body')
        ) : (
          <Stack gap="xs">
            <Text size="sm">{t('cycles.status.close.pendingIntro')}</Text>
            <List size="sm" spacing={4} aria-label={t('cycles.status.close.pendingIntro')}>
              {pending.map((item) => (
                <List.Item key={item.key}>{item.text}</List.Item>
              ))}
            </List>
            <Text size="sm">{t('cycles.status.close.pendingOutro')}</Text>
          </Stack>
        )
      }
      confirmLabel={
        pending.length === 0
          ? t('cycles.status.close.confirm')
          : t('cycles.status.close.confirmAnyway')
      }
      loading={close.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}

function ReopenDialog({ cycle, onClose }: DialogProps) {
  const reopen = useReopenCycle();
  const confirm = () =>
    reopen.mutate(cycle.id, {
      onSuccess: () => {
        toast.success(t('cycles.reopen.done', { label: cycle.label }));
        onClose();
      },
      onError: (error) => {
        toast.error(errorMessage(error));
        onClose();
      },
    });

  return (
    <ConfirmDialog
      opened
      danger={false}
      title={t('cycles.reopen.titleNamed', { label: cycle.label })}
      message={t('cycles.reopen.body')}
      confirmLabel={t('cycles.reopen.confirm')}
      loading={reopen.isPending}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}
