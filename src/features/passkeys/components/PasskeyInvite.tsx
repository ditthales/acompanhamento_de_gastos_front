import { Button, CloseButton, Text } from '@mantine/core';
import { IconFingerprint } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { usePasskeys, usePasskeySupport } from '../hooks/usePasskeys';
import { maker } from '../lib/device';
import { closeInvite, isInviteDue, markInviteSeen } from '../lib/invite';
import { CreatePasskeyDialog } from './PasskeyDialogs';
import classes from './Passkeys.module.css';

/**
 * "Da próxima vez, entre com Face ID" (FE-160): uma vez por aparelho, para quem acabou de entrar com a
 * senha e não tem chave nenhuma. `children` é o que fica no lugar quando ele não aparece: um convite só
 * por vez.
 */
export function PasskeyInvite({ children }: { children?: ReactNode }) {
  const { user } = useSession();
  const [due, setDue] = useState(isInviteDue);
  const [creating, setCreating] = useState(false);
  const { biometrics } = usePasskeySupport();
  const wanted = due && biometrics && user?.is_demo !== true;
  const passkeys = usePasskeys({ enabled: wanted });
  // Com o diálogo aberto a lista muda, e o convite só sai quando ele fechar.
  const shown = wanted && (creating || passkeys.data?.length === 0);
  useEffect(() => {
    if (shown) markInviteSeen();
  }, [shown]);
  if (!shown) return children;

  const close = () => {
    closeInvite();
    setDue(false);
  };
  return (
    <section className={classes.invite} aria-labelledby="passkey-invite">
      <IconFingerprint size={32} stroke={1.4} aria-hidden="true" className={classes.inviteIcon} />
      <div>
        <Text fw={600} id="passkey-invite">
          {t(`passkeys.invite.title.${maker()}`)}
        </Text>
        <Text size="sm" c="dimmed">
          {t('passkeys.invite.body')}
        </Text>
      </div>
      <CloseButton aria-label={t('passkeys.invite.dismiss')} onClick={close} />
      <Button className={classes.inviteAction} variant="light" onClick={() => setCreating(true)}>
        {t('passkeys.invite.action')}
      </Button>
      {creating && <CreatePasskeyDialog onClose={() => setCreating(false)} onCreated={close} />}
    </section>
  );
}
