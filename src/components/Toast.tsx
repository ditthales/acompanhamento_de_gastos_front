import { Button, Group, Text } from '@mantine/core';
import { notifications, Notifications } from '@mantine/notifications';
import { IconCheck, IconX } from '@tabler/icons-react';
import { t } from '@/i18n/pt-BR';
import classes from './Toast.module.css';

/** Quanto tempo o aviso de sucesso fica na tela; com "Desfazer", é o prazo para desfazer. */
export const TOAST_DURATION_MS = 5000;
const ERROR_DURATION_MS = 8000;

/** Onde os avisos aparecem. Fica uma vez em `AppProviders`; até 3 na tela, o resto em fila. */
export function Toaster() {
  return (
    <Notifications className={classes.toaster} position="bottom-center" limit={3} zIndex={1000} />
  );
}

let counter = 0;

export interface SuccessToastOptions {
  title?: string;
  /** Mostra "Desfazer"; o clique chama `onUndo` e fecha o aviso. */
  onUndo?: () => void;
  /** Prazo em ms. Padrão: 5 s. */
  duration?: number;
}

/**
 * Avisos de sucesso e erro (`@mantine/notifications`). O de sucesso pode ter "Desfazer", usado em
 * pagar/desmarcar (FE-054). Cada chamada devolve o id do aviso.
 */
export const toast = {
  success(
    message: string,
    { title, onUndo, duration = TOAST_DURATION_MS }: SuccessToastOptions = {},
  ) {
    const id = `toast-${++counter}`;
    notifications.show({
      id,
      closeButtonProps: { 'aria-label': t('components.toast.close') },
      color: 'teal',
      icon: <IconCheck size={18} aria-hidden="true" />,
      title,
      autoClose: duration,
      message: onUndo ? (
        <Group justify="space-between" gap="sm" wrap="nowrap">
          <Text size="sm">{message}</Text>
          <Button
            // Mensagem comprida quebra a linha, sem cortar o botão.
            flex="none"
            size="compact-sm"
            variant="subtle"
            onClick={() => {
              notifications.hide(id);
              onUndo();
            }}
          >
            {t('actions.undo')}
          </Button>
        </Group>
      ) : (
        message
      ),
    });
    return id;
  },

  error(message: string, { title = t('components.toast.error') }: { title?: string } = {}) {
    const id = `toast-${++counter}`;
    notifications.show({
      id,
      closeButtonProps: { 'aria-label': t('components.toast.close') },
      color: 'red',
      icon: <IconX size={18} aria-hidden="true" />,
      title,
      message,
      autoClose: ERROR_DURATION_MS,
    });
    return id;
  },

  hide: (id: string) => notifications.hide(id),
  clear: () => notifications.clean(),
};
