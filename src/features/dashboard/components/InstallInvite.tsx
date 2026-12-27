import { Button, CloseButton, Text } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useToday } from '@/features/auth/hooks/useToday';
import { t } from '@/i18n/pt-BR';
import { promptInstall, useInstall } from '@/lib/install';
import { dismissInvite, visitInvite } from '../lib/install-invite';
import classes from './InstallInvite.module.css';

/** Celular ou tablet, em que a tela inicial é o caminho para o app. */
const isTouchDevice = () => window.matchMedia('(pointer: coarse)').matches;

/**
 * Convite para pôr o app na tela inicial (FE-154), no celular e só no navegador. As regras de quando
 * aparece estão em `install-invite.ts`; o caminho completo fica em Configurações.
 */
export function InstallInvite() {
  const today = useToday();
  const install = useInstall();
  const [open, setOpen] = useState(() => isTouchDevice() && visitInvite(today));
  if (!open || (install !== 'promptable' && install !== 'ios')) return null;

  const dismiss = () => {
    dismissInvite(today);
    setOpen(false);
  };
  return (
    <section className={classes.invite} aria-labelledby="install-invite">
      <img src="/icons/icon.svg" alt="" width={48} height={48} className={classes.icon} />
      <div>
        <Text fw={600} id="install-invite">
          {t('install.invite.title')}
        </Text>
        <Text size="sm" c="dimmed">
          {t('install.invite.body')}
        </Text>
      </div>
      <CloseButton aria-label={t('install.invite.dismiss')} onClick={dismiss} />
      {install === 'promptable' ? (
        <Button
          className={classes.action}
          variant="light"
          onClick={() =>
            void promptInstall().then((outcome) =>
              outcome === 'dismissed' ? dismiss() : setOpen(false),
            )
          }
        >
          {t('install.action')}
        </Button>
      ) : (
        <Button
          className={classes.action}
          variant="light"
          component={Link}
          to="/configuracoes#app-no-celular"
        >
          {t('install.invite.how')}
        </Button>
      )}
    </section>
  );
}
