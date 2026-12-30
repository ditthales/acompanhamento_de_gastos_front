import { Button, Group, Modal, Text } from '@mantine/core';
import { IconDownload, IconShare2 } from '@tabler/icons-react';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import { PDF_TYPE } from '@/lib/pdf/type';
import { canShareFiles, deliverFile } from '@/lib/share-file';
import { useStatementPdf } from '../hooks/useStatementPdf';

export interface ShareStatementButtonProps {
  person: PersonBalances['person'];
  /** Extrato inteiro: entram também os ciclos zerados, como na tela. */
  includeZero?: boolean;
  /** Só este ciclo. */
  cycleId?: string;
}

/**
 * O extrato em PDF (FE-137): "Compartilhar PDF" abre a folha do celular, "Baixar PDF" salva no
 * computador. Se o preparo demorar a ponto de o navegador recusar a folha, um diálogo pede outro toque.
 */
export function ShareStatementButton({
  person,
  includeZero = false,
  cycleId,
}: ShareStatementButtonProps) {
  const pdf = useStatementPdf(person.id, { includeZero, cycleId });
  const [sharing] = useState(() => canShareFiles(PDF_TYPE));
  const [ready, setReady] = useState<File | null>(null);
  const action = sharing ? 'share' : 'download';
  const Icon = sharing ? IconShare2 : IconDownload;

  const deliver = async (prepare: () => Promise<File>) => {
    try {
      const file = await prepare();
      setReady((await deliverFile(file)) === 'needs_tap' ? file : null);
    } catch (error) {
      setReady(null);
      toast.error(`${t('people.statement.share.error')} ${errorMessage(error)}`);
    }
  };

  return (
    <>
      <Button
        variant="default"
        size={cycleId ? 'xs' : undefined}
        leftSection={<Icon size={cycleId ? 16 : 18} aria-hidden="true" />}
        loading={pdf.isPending}
        onClick={() => void deliver(() => pdf.mutateAsync())}
      >
        {t(`people.statement.share.${cycleId ? (`${action}Cycle` as const) : action}`)}
      </Button>
      <Modal
        opened={ready !== null}
        onClose={() => setReady(null)}
        title={t('people.statement.share.readyTitle')}
        centered
        withCloseButton={false}
      >
        <Text size="sm">{t('people.statement.share.readyBody', { name: person.name })}</Text>
        <Group justify="flex-end" mt="lg">
          <Button variant="default" onClick={() => setReady(null)}>
            {t('actions.cancel')}
          </Button>
          <Button
            data-autofocus
            onClick={() => ready && void deliver(() => Promise.resolve(ready))}
          >
            {t('people.statement.share.readyAction')}
          </Button>
        </Group>
      </Modal>
    </>
  );
}
