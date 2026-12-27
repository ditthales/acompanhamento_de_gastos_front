import { Button, Text } from '@mantine/core';
import { IconBell } from '@tabler/icons-react';
import { useState } from 'react';
import { t } from '@/i18n/pt-BR';
import { useNotificationDevice, useNotificationSwitch } from '../hooks/useNotifications';
import { dismissInvite, wasInviteDismissed } from '../lib/invite';
import classes from './NotificationInvite.module.css';

/**
 * "Quer ser avisado no dia?" (FE-158), acima do checklist quando há algo por vencer. Dispensado, não volta.
 */
export function NotificationInvite() {
  const { state, publicKey } = useNotificationDevice();
  const { turnOn, isPending } = useNotificationSwitch(publicKey);
  const [dismissed, setDismissed] = useState(wasInviteDismissed);
  if (dismissed || state !== 'off') return null;
  return (
    <div className={classes.invite}>
      <IconBell size={18} stroke={1.6} aria-hidden="true" className={classes.icon} />
      <Text size="sm">{t('notifications.invite.question')}</Text>
      <div className={classes.actions}>
        <Button size="compact-sm" variant="light" loading={isPending} onClick={() => turnOn()}>
          {t('notifications.invite.accept')}
        </Button>
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          onClick={() => {
            dismissInvite();
            setDismissed(true);
          }}
        >
          {t('notifications.invite.dismiss')}
        </Button>
      </div>
    </div>
  );
}
