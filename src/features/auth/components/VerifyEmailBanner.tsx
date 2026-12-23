import { CloseButton, Text } from '@mantine/core';
import { useState } from 'react';
import { useMe } from '@/features/settings/hooks/useMe';
import { t } from '@/i18n/pt-BR';
import { readPreference, writePreference } from '@/lib/storage';
import { useSession } from '../session';
import { ResendVerificationButton } from './ResendVerificationButton';
import classes from './VerifyEmailBanner.module.css';

const DISMISSED_KEY = 'verify-email-dismissed-at';
/** Dispensar esconde o aviso por 7 dias. */
export const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function isDismissed(): boolean {
  const at = readPreference<unknown>(DISMISSED_KEY);
  return typeof at === 'number' && Date.now() - at < DISMISS_MS;
}

/**
 * Aviso no topo para quem ainda não confirmou o e-mail (FE-113). Some sozinho quando a pessoa
 * confirma em outra aba e volta: o `useMe` refaz a busca ao mostrar a janela.
 */
export function VerifyEmailBanner() {
  const { user } = useSession();
  const [dismissed, setDismissed] = useState(isDismissed);
  // Quem já abriu o app confirmado não precisa de mais uma busca.
  const me = useMe({ enabled: !dismissed && user?.email_verified_at === null }).data;
  if (dismissed || !me || me.email_verified_at !== null) return null;

  return (
    <section className={classes.banner} aria-label={t('auth.verify.bannerLabel')}>
      <div className={classes.content}>
        <Text size="sm" className={classes.text}>
          {t('auth.verify.banner', { email: me.email })}
        </Text>
        <ResendVerificationButton email={me.email} variant="subtle" size="compact-sm" />
      </div>
      <CloseButton
        aria-label={t('auth.verify.dismiss')}
        onClick={() => {
          writePreference(DISMISSED_KEY, Date.now());
          setDismissed(true);
        }}
      />
    </section>
  );
}
