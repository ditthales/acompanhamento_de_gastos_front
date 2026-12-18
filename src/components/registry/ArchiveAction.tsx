import { ActionIcon, Tooltip } from '@mantine/core';
import { IconArchive, IconRestore } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { t } from '@/i18n/pt-BR';

export interface ArchiveActionProps {
  /** Nome do item, para o rótulo e a confirmação. */
  name: string;
  archived: boolean;
  /** `DELETE` do recurso. Se rejeitar, quem chamou mostra o erro; o diálogo fecha de todo jeito. */
  onArchive: () => Promise<unknown>;
  /** `PATCH { archived: false }`. */
  onRestore: () => Promise<unknown>;
  /** Texto da confirmação, quando o padrão não basta (ex.: categoria-pai leva as filhas). */
  message?: ReactNode;
}

/**
 * Arquivar (com confirmação que explica que o histórico continua) ou, para os arquivados,
 * Restaurar direto. Comum às telas de cadastro (FE-020 a FE-024).
 */
export function ArchiveAction({
  name,
  archived,
  onArchive,
  onRestore,
  message,
}: ArchiveActionProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch {
      // Quem chamou já trata o erro (aviso ou diálogo de bloqueios).
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  if (archived) {
    const label = t('registry.restoreItem', { name });
    return (
      <Tooltip label={t('registry.restore')}>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={label}
          loading={busy}
          onClick={() => void run(onRestore)}
        >
          <IconRestore size={18} aria-hidden="true" />
        </ActionIcon>
      </Tooltip>
    );
  }

  return (
    <>
      <Tooltip label={t('registry.archive')}>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t('registry.archiveItem', { name })}
          onClick={() => setConfirming(true)}
        >
          <IconArchive size={18} aria-hidden="true" />
        </ActionIcon>
      </Tooltip>
      <ConfirmDialog
        opened={confirming}
        title={t('registry.archiveTitle', { name })}
        message={message ?? t('registry.archiveBody')}
        confirmLabel={t('registry.archive')}
        loading={busy}
        onConfirm={() => void run(onArchive)}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
