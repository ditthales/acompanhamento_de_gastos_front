import { Alert, Button, Group, Modal, Stack, Text, VisuallyHidden } from '@mantine/core';
import { IconDownload, IconRefresh, IconShare2 } from '@tabler/icons-react';
import { useRef, useState, type SVGProps } from 'react';
import { CycleBadge } from '@/components/CycleBadge';
import { useOutbox } from '@/features/transactions/hooks/useOutbox';
import { t } from '@/i18n/pt-BR';
import type { CycleBadgeKind } from '@/lib/dates';
import { PDF_TYPE } from '@/lib/pdf/type';
import { canShareFiles, deliverFile } from '@/lib/share-file';
import { useCyclePdf } from '../hooks/useCyclePdf';
import type { Cycle } from '../types';
import classes from './CyclePdfDialog.module.css';

export interface CyclePdfDialogProps {
  opened: boolean;
  cycle: Pick<Cycle, 'id' | 'label'>;
  /** O selo como a tela o conhece. Com o PDF pronto, vale o do PDF. */
  kind: CycleBadgeKind;
  onClose: () => void;
}

/**
 * "PDF do ciclo" (FE-179, D-056): diz o que vai sair conforme a situação e entrega o arquivo. O preparo
 * começa ao abrir; o botão mantém o foco o tempo todo e só muda de nome.
 */
export function CyclePdfDialog({ opened, cycle, kind, onClose }: CyclePdfDialogProps) {
  const waiting = useOutbox().filter((item) => item.body.cycle_id === cycle.id);
  // Se um deles for enviado com o diálogo aberto, o aviso some, e o PDF precisa passar a tê-lo.
  const version = waiting.map((item) => item.id).join();
  const { pdf, retry } = useCyclePdf(cycle.id, { enabled: opened, version });
  const [sharing] = useState(() => canShareFiles(PDF_TYPE));
  /** O arquivo que não chegou a sair, e por quê. */
  const [refused, setRefused] = useState<{ file: File; tapAgain: boolean } | null>(null);
  const delivering = useRef(false);

  const badge = pdf.status === 'ready' ? pdf.badge : kind;
  const problem = pdf.status === 'ready' && refused?.file === pdf.file ? refused : null;
  const DeliverIcon = sharing ? IconShare2 : IconDownload;

  const deliver = async (file: File) => {
    if (delivering.current) return;
    delivering.current = true;
    setRefused(null);
    try {
      const result = await deliverFile(file);
      if (result === 'needs_tap') setRefused({ file, tapAgain: true });
      else if (result !== 'cancelled') onClose();
    } catch {
      setRefused({ file, tapAgain: false });
    } finally {
      delivering.current = false;
    }
  };
  const act = () => {
    if (pdf.status === 'ready') void deliver(pdf.file);
    else if (pdf.status === 'error') retry();
  };

  const error =
    pdf.status === 'error'
      ? pdf.message
      : problem && t(`cycles.pdf.dialog.${problem.tapAgain ? 'tapAgain' : 'error'}`);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('cycles.pdf.action')}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      <div className={classes.body}>
        <Sheet kind={badge} />
        <Stack gap="xs">
          <Group gap="xs">
            <Text className={classes.cycle}>{cycle.label}</Text>
            <CycleBadge kind={badge} />
          </Group>
          <Text size="sm">{t(`cycles.pdf.dialog.about.${badge}`)}</Text>
          <Text size="sm" c="dimmed">
            {t('cycles.pdf.dialog.paper')}
          </Text>
        </Stack>
      </div>
      {waiting.length > 0 && (
        <Alert color="yellow" variant="light" mt="md">
          {waiting.length === 1
            ? t('cycles.pdf.dialog.waitingOne')
            : t('cycles.pdf.dialog.waiting', { count: waiting.length })}
        </Alert>
      )}
      {error && (
        <Alert color="red" role="alert" mt="md">
          {error}
        </Alert>
      )}
      <VisuallyHidden role="status">
        {opened && pdf.status !== 'error' && t(`cycles.pdf.dialog.${pdf.status}`)}
      </VisuallyHidden>
      <Group justify="flex-end" mt="lg">
        <Button
          data-autofocus
          // `disabled` tiraria o foco do botão enquanto o PDF é preparado.
          aria-disabled={pdf.status === 'preparing' || undefined}
          data-disabled={pdf.status === 'preparing' || undefined}
          leftSection={
            pdf.status === 'ready' ? (
              <DeliverIcon size={18} aria-hidden="true" />
            ) : (
              pdf.status === 'error' && <IconRefresh size={18} aria-hidden="true" />
            )
          }
          onClick={act}
        >
          {pdf.status === 'preparing' && t('cycles.pdf.dialog.preparing')}
          {pdf.status === 'ready' && t(`cycles.pdf.dialog.${sharing ? 'share' : 'download'}`)}
          {pdf.status === 'error' && t('actions.retry')}
        </Button>
      </Group>
    </Modal>
  );
}

/** O contorno do quadro da situação, como em `cycle-pdf/render.ts`. */
const OUTLINE: Record<CycleBadgeKind, SVGProps<SVGRectElement>> = {
  closed: { strokeWidth: 3 },
  current: { strokeWidth: 1 },
  reopened: { strokeWidth: 1 },
  planned: { strokeWidth: 1, strokeDasharray: '3 2.5' },
};

function Sheet({ kind }: { kind: CycleBadgeKind }) {
  return (
    <svg viewBox="0 0 84 119" className={classes.sheet} aria-hidden="true">
      <circle cx="7" cy="45" r="2.5" className={classes.hole} />
      <circle cx="7" cy="74" r="2.5" className={classes.hole} />
      <rect x="17" y="12" width="54" height="17" className={classes.status} {...OUTLINE[kind]} />
      <path
        d="M23 20.5h24M17 40h22M17 48h54M17 55h54M17 62h54M17 75h30M17 83h54M17 90h54M17 97h54M17 104h38"
        className={classes.line}
      />
    </svg>
  );
}
