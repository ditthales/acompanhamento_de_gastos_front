import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useSendNow } from '@/features/transactions/components/OutboxSync';
import { useAllOutbox } from '@/features/transactions/hooks/useOutbox';
import { discardAllOf, type OutboxItem } from '@/features/transactions/lib/outbox';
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
  const outbox = useAllOutbox();
  const sendNow = useSendNow();
  const [asking, setAsking] = useState<LogoutOptions | null>(null);
  const [busy, setBusy] = useState<'sending' | 'leaving' | null>(null);
  const [failed, setFailed] = useState(false);

  const isMine = (item: OutboxItem) => item.user_id === session.user?.id;
  /** Sair de todas as contas (FE-173) leva a fila de todas. */
  const waitingFor = ({ allAccounts }: LogoutOptions) =>
    allAccounts ? outbox : outbox.filter(isMine);

  const leave = async (options: LogoutOptions) => {
    setBusy('leaving');
    const owners = new Set(waitingFor(options).map((item) => item.user_id));
    for (const owner of owners) await discardAllOf(owner);
    await session.logout(options);
  };
  const signOut = async (options: LogoutOptions = {}) => {
    if (waitingFor(options).length === 0) return session.logout(options);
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

  const waiting = waitingFor(asking ?? {}).length;
  // Daqui só dá para enviar os da conta aberta.
  const canSend = waitingFor(asking ?? {}).every(isMine);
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
          {canSend && (
            <Button
              loading={busy === 'sending'}
              disabled={busy === 'leaving'}
              onClick={() => void send()}
            >
              {t('outbox.sendNow')}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
  return { signOut, dialog };
}
