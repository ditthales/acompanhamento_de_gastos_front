import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useSendNow } from '@/features/transactions/components/OutboxSync';
import { useMyOutbox } from '@/features/transactions/hooks/useOutbox';
import { discardAllOf } from '@/features/transactions/lib/outbox';
import { t } from '@/i18n/pt-BR';
import { useSession } from '../session';
import type { LogoutOptions } from '../session-store';

/**
 * Sair pelo botão. Com lançamentos na fila (FE-157), avisa antes: sair apaga o que está no aparelho.
 * `dialog` precisa estar na tela de quem chama.
 */
export function useSignOut(): {
  signOut: (options?: LogoutOptions) => Promise<void>;
  dialog: ReactNode;
} {
  const session = useSession();
  const waiting = useMyOutbox().length;
  const sendNow = useSendNow();
  const [asking, setAsking] = useState<LogoutOptions | null>(null);
  const [busy, setBusy] = useState<'sending' | 'leaving' | null>(null);
  const [failed, setFailed] = useState(false);

  const leave = async (options: LogoutOptions) => {
    setBusy('leaving');
    if (session.user) await discardAllOf(session.user.id);
    await session.logout(options);
  };
  const signOut = async (options: LogoutOptions = {}) => {
    if (waiting === 0) return session.logout(options);
    setFailed(false);
    setAsking(options);
  };
  const send = async () => {
    setFailed(false);
    setBusy('sending');
    if (await sendNow()) return session.logout(asking ?? {});
    setBusy(null);
    setFailed(true);
  };

  const dialog = (
    <Modal
      opened={asking !== null}
      onClose={() => busy === null && setAsking(null)}
      title={t('outbox.signOut.title')}
      centered
      withCloseButton={false}
    >
      <Stack gap="md">
        <Text size="sm">
          {waiting === 1
            ? t('outbox.signOut.messageOne')
            : t('outbox.signOut.message', { count: waiting })}
        </Text>
        {failed && (
          <Alert color="red" role="alert">
            {t('outbox.signOut.failed')}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button
            variant="default"
            disabled={busy !== null}
            onClick={() => setAsking(null)}
            data-autofocus
          >
            {t('actions.cancel')}
          </Button>
          <Button
            variant="outline"
            color="red"
            loading={busy === 'leaving'}
            disabled={busy === 'sending'}
            onClick={() => void leave(asking ?? {})}
          >
            {t('outbox.signOut.leave')}
          </Button>
          <Button
            loading={busy === 'sending'}
            disabled={busy === 'leaving'}
            onClick={() => void send()}
          >
            {t('outbox.sendNow')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
  return { signOut, dialog };
}
