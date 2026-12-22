import { ActionIcon, Button, Tooltip } from '@mantine/core';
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
  /** Botão com texto, para quando arquivar é a ação sugerida (reserva com alvo atingido). */
  labelled?: boolean;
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
  labelled = false,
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

  const text = t(archived ? 'registry.restore' : 'registry.archive');
  const label = t(archived ? 'registry.restoreItem' : 'registry.archiveItem', { name });
  const TriggerIcon = archived ? IconRestore : IconArchive;
  const trigger = {
    'aria-label': label,
    loading: archived && busy,
    onClick: () => (archived ? void run(onRestore) : setConfirming(true)),
  };
  const button = labelled ? (
    <Button
      {...trigger}
      variant="default"
      size="xs"
      leftSection={<TriggerIcon size={16} aria-hidden="true" />}
    >
      {text}
    </Button>
  ) : (
    <Tooltip label={text}>
      <ActionIcon {...trigger} variant="subtle" color="gray">
        <TriggerIcon size={18} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  );

  if (archived) return button;

  return (
    <>
      {button}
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
