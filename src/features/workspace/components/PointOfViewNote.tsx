import { Button, Text } from '@mantine/core';
import { useState } from 'react';
import classes from '@/features/auth/components/VerifyEmailBanner.module.css';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { readPreference, writePreference } from '@/lib/storage';
import { useWorkspace } from '../api';

/**
 * Num espaço compartilhado, "eu" é uma pessoa só (BE-183): para os outros membros, "você" e "minha
 * parte" são de outra pessoa, e isto diz de quem. Some de vez depois de "Entendi".
 */
export function PointOfViewNote() {
  const { user, workspaceId } = useSession();
  const self = useWorkspace().data?.self_person_name;
  const key = `point-of-view:${workspaceId}`;
  const [seen, setSeen] = useState(() => readPreference<boolean>(key) === true);
  if (seen || !user || !self || self === user.display_name) return null;
  return (
    <section className={classes.banner} aria-label={t('workspaces.pointOfView.label')}>
      <div className={classes.content}>
        <Text size="sm" className={classes.text}>
          {t('workspaces.pointOfView.body', { name: self })}
        </Text>
        <Button
          variant="subtle"
          size="compact-sm"
          onClick={() => {
            writePreference(key, true);
            setSeen(true);
          }}
        >
          {t('workspaces.pointOfView.ok')}
        </Button>
      </div>
    </section>
  );
}
