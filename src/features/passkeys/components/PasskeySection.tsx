import { Button, Group, Skeleton, Stack, Text } from '@mantine/core';
import { IconFingerprint } from '@tabler/icons-react';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { SettingsSection } from '@/features/settings/components/SettingsSection';
import { t } from '@/i18n/pt-BR';
import { daysBetween, formatDate, todayIn } from '@/lib/dates';
import { useDeletePasskey, usePasskeys, usePasskeySupport } from '../hooks/usePasskeys';
import { maker } from '../lib/device';
import type { Passkey } from '../types';
import { CreatePasskeyDialog, RenamePasskeyDialog } from './PasskeyDialogs';
import classes from './Passkeys.module.css';

function lastUse(passkey: Passkey, timeZone: string | null | undefined): string {
  if (!passkey.last_used_at) return t('passkeys.list.neverUsed');
  const day = todayIn(timeZone, new Date(passkey.last_used_at));
  const days = daysBetween(day, todayIn(timeZone));
  if (days <= 0) return t('passkeys.list.usedToday');
  if (days === 1) return t('passkeys.list.usedYesterday');
  return t('passkeys.list.usedOn', { date: formatDate(day) });
}

/**
 * Configurações › "Entrar com Face ID ou Touch ID" (FE-160). Sem biometria, só aparece para quem já tem
 * alguma chave (D-044): é por onde se apaga a de um telefone perdido.
 */
export function PasskeySection() {
  const { user } = useSession();
  const { biometrics } = usePasskeySupport();
  const passkeys = usePasskeys();
  const remove = useDeletePasskey();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Passkey | null>(null);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const [confirming, setConfirming] = useState(false);
  const list = passkeys.data ?? [];
  if (!biometrics && list.length === 0) return null;

  const confirm = async () => {
    if (!removing) return;
    try {
      await remove.mutateAsync(removing.id);
      toast.success(t('passkeys.remove.done', { name: removing.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
    setConfirming(false);
  };

  let content;
  if (passkeys.isLoadingError) {
    content = (
      <Stack gap="xs" align="flex-start">
        <Text size="sm" role="alert">
          {errorMessage(passkeys.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void passkeys.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!passkeys.data) {
    content = (
      <div role="status" aria-label={t('app.loading')}>
        <Skeleton height={44} />
      </div>
    );
  } else if (list.length > 0) {
    content = (
      <ul className={classes.list} aria-label={t('passkeys.list.title')}>
        {list.map((passkey) => (
          <li key={passkey.id} className={classes.item}>
            <div className={classes.text}>
              <span className={classes.name}>{passkey.name}</span>
              <span className={classes.facts}>
                {t('passkeys.list.created', {
                  date: formatDate(todayIn(user?.timezone, new Date(passkey.created_at))),
                })}
                <br />
                {lastUse(passkey, user?.timezone)}
              </span>
            </div>
            <Group gap="xs" wrap="nowrap">
              <Button
                variant="default"
                size="xs"
                aria-label={t('passkeys.rename.label', { name: passkey.name })}
                onClick={() => setRenaming(passkey)}
              >
                {t('passkeys.rename.action')}
              </Button>
              <Button
                variant="outline"
                color="red"
                size="xs"
                aria-label={t('passkeys.remove.label', { name: passkey.name })}
                onClick={() => {
                  setRemoving(passkey);
                  setConfirming(true);
                }}
              >
                {t('passkeys.remove.action')}
              </Button>
            </Group>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <SettingsSection title={t(`passkeys.title.${maker()}`)} description={t('passkeys.description')}>
      <Stack gap="md" align="stretch">
        {content}
        {biometrics && (
          <div>
            <Button
              variant="default"
              leftSection={<IconFingerprint size={18} stroke={1.6} aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              {t('passkeys.create.open')}
            </Button>
          </div>
        )}
      </Stack>
      {creating && <CreatePasskeyDialog onClose={() => setCreating(false)} />}
      {renaming && <RenamePasskeyDialog passkey={renaming} onClose={() => setRenaming(null)} />}
      <ConfirmDialog
        opened={confirming}
        title={t('passkeys.remove.title', { name: removing?.name ?? '' })}
        message={t(`passkeys.remove.message.${maker()}`)}
        confirmLabel={t('passkeys.remove.action')}
        loading={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void confirm()}
      />
    </SettingsSection>
  );
}
