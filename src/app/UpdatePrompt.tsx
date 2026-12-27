import { Button, CloseButton, Paper, Text } from '@mantine/core';
import { useState, useSyncExternalStore } from 'react';
import { t } from '@/i18n/pt-BR';
import { appUpdate, type AppUpdate } from './app-update';
import classes from './UpdatePrompt.module.css';

/**
 * "Há uma versão nova" (FE-153). Fica acima da barra de baixo e atrás dos diálogos, para não cobrir o
 * botão de salvar. Dispensar vale até a próxima abertura do app.
 */
export function UpdatePrompt({ update = appUpdate }: { update?: AppUpdate }) {
  const ready = useSyncExternalStore(update.subscribe, update.isReady);
  const [dismissed, setDismissed] = useState(false);
  const visible = ready && !dismissed;
  return (
    <div aria-live="polite" className={classes.region}>
      {visible && (
        <Paper withBorder shadow="sm" radius="md" className={classes.prompt}>
          <Text size="sm">{t('update.title')}</Text>
          <Button size="compact-sm" onClick={update.apply}>
            {t('update.action')}
          </Button>
          <CloseButton
            size="sm"
            aria-label={t('update.dismiss')}
            onClick={() => setDismissed(true)}
          />
        </Paper>
      )}
    </div>
  );
}
