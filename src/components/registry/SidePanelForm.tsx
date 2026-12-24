import { Drawer, Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import type { ReactNode } from 'react';
import { t } from '@/i18n/pt-BR';

export interface SidePanelFormProps {
  opened: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/**
 * Onde abre o formulário de um cadastro (FE-020 a FE-024): painel lateral à direita no computador,
 * para a lista continuar à vista; diálogo de tela cheia no celular.
 */
export function SidePanelForm({ opened, onClose, title, children }: SidePanelFormProps) {
  const mobile = useMediaQuery('(max-width: 48em)');
  if (mobile) {
    return (
      <Modal
        opened={opened}
        onClose={onClose}
        title={title}
        fullScreen
        closeButtonProps={{ 'aria-label': t('actions.close') }}
      >
        {children}
      </Modal>
    );
  }
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      title={title}
      position="right"
      size={440}
      padding="lg"
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {children}
    </Drawer>
  );
}
