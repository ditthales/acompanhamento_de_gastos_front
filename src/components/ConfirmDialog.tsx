import { Button, Group, Modal, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { t } from '@/i18n/pt-BR';

export interface ConfirmDialogProps {
  opened: boolean;
  title: string;
  /** O que vai acontecer, em texto claro ("As 4 parcelas futuras serão removidas."). */
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Ação destrutiva: botão vermelho. Padrão `true`. */
  danger?: boolean;
  /** Confirmar não é possível agora; `message` diz por quê. */
  confirmDisabled?: boolean;
  /** Confirmação em andamento: botão girando e o diálogo não fecha. */
  loading?: boolean;
}

/**
 * Confirmação para ações destrutivas. O foco começa no botão seguro (Cancelar) e Esc cancela,
 * para um Enter distraído não apagar nada.
 */
export function ConfirmDialog({
  opened,
  title,
  message,
  confirmLabel = t('actions.confirm'),
  cancelLabel = t('actions.cancel'),
  onConfirm,
  onCancel,
  danger = true,
  confirmDisabled = false,
  loading = false,
}: ConfirmDialogProps) {
  return (
    <Modal
      opened={opened}
      onClose={() => !loading && onCancel()}
      title={title}
      centered
      closeOnClickOutside={!loading}
      closeOnEscape={!loading}
      withCloseButton={false}
    >
      {typeof message === 'string' ? <Text size="sm">{message}</Text> : message}
      <Group justify="flex-end" mt="lg">
        <Button variant="default" onClick={onCancel} disabled={loading} data-autofocus>
          {cancelLabel}
        </Button>
        <Button
          color={danger ? 'red' : undefined}
          onClick={onConfirm}
          loading={loading}
          disabled={confirmDisabled}
        >
          {confirmLabel}
        </Button>
      </Group>
    </Modal>
  );
}
