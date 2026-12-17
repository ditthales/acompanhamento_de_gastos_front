import { Button } from '@mantine/core';
import { IconDevicesOff } from '@tabler/icons-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';

/**
 * "Sair de todos os dispositivos" (FE-013): confirma e chama `POST /v1/auth/logout` com
 * `{ all_sessions: true }` (BE-014). Daí em diante é o mesmo fluxo do Sair (FE-012): limpa a
 * sessão, o cache e as preferências, mesmo se a API falhar, e o guarda leva para `/entrar`.
 */
export function SignOutEverywhere() {
  const session = useSession();
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(false);

  const confirm = async () => {
    setPending(true);
    await session.logout({ allSessions: true });
  };

  return (
    <>
      <Button
        variant="outline"
        color="red"
        leftSection={<IconDevicesOff size={16} stroke={1.6} aria-hidden="true" />}
        onClick={() => setOpened(true)}
      >
        {t('settings.sessions.signOutAll')}
      </Button>
      <ConfirmDialog
        opened={opened}
        title={t('settings.sessions.confirmTitle')}
        message={t('settings.sessions.confirmMessage')}
        confirmLabel={t('settings.sessions.confirm')}
        loading={pending}
        onCancel={() => setOpened(false)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
