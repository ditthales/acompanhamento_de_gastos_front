import { Anchor, Button, Select, Skeleton, Stack, Switch, Text } from '@mantine/core';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useDeviceAccounts } from '@/features/auth/hooks/useDeviceAccounts';
import { useSession } from '@/features/auth/session';
import { firstName } from '@/features/auth/switch-account';
import { isIos } from '@/lib/install';
import { isStandalone } from '@/lib/standalone';
import {
  useNotificationPreferences,
  useNotificationSwitch,
  useSendTest,
  useUpdatePreferences,
} from '../hooks/useNotifications';
import { isBadgeSupported } from '@/lib/app-badge';
import { useBadgePreference } from '../hooks/useAppBadge';
import type { DeviceState } from '../lib/push';
import classes from './NotificationSettings.module.css';

/** Interruptor com explicação, sem que ela entre no nome lido pelo leitor de tela. */
function Option({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const hintId = useId();
  return (
    <div>
      <Switch
        checked={checked}
        disabled={disabled}
        label={label}
        aria-describedby={hint ? hintId : undefined}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      {hint && (
        <Text size="sm" c="dimmed" id={hintId} className={classes.hint}>
          {hint}
        </Text>
      )}
    </div>
  );
}

const HOURS = Array.from({ length: 16 }, (_, i) => ({ value: String(i + 6), label: `${i + 6}h` }));
const DAYS = (['none', 'one', 'two', 'three'] as const).map((key, n) => ({
  value: String(n),
  label: t(`notifications.days.${key}`),
}));

function Preferences() {
  const preferences = useNotificationPreferences(true);
  const { mutate } = useUpdatePreferences();
  if (preferences.isLoadingError) {
    return (
      <Stack gap="xs" align="flex-start">
        <Text size="sm" role="alert">
          {errorMessage(preferences.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void preferences.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  }
  if (!preferences.data) {
    return (
      <div role="status" aria-label={t('app.loading')}>
        <Skeleton height={120} />
      </div>
    );
  }
  const { due_reminders, hour, days_before, include_income, show_details } = preferences.data;
  return (
    <Stack gap="md">
      <Option
        label={t('notifications.dueReminders')}
        checked={due_reminders}
        onChange={(value) => mutate({ due_reminders: value })}
      />
      {due_reminders && (
        <>
          <div className={classes.when}>
            <Select
              label={t('notifications.hour')}
              data={HOURS}
              value={String(hour)}
              allowDeselect={false}
              onChange={(value) => value && mutate({ hour: Number(value) })}
            />
            <Select
              label={t('notifications.when')}
              data={DAYS}
              value={String(days_before)}
              allowDeselect={false}
              onChange={(value) => value && mutate({ days_before: Number(value) })}
            />
          </div>
          <Option
            label={t('notifications.includeIncome')}
            checked={include_income}
            onChange={(value) => mutate({ include_income: value })}
          />
          <Option
            label={t('notifications.showDetails')}
            hint={t('notifications.showDetailsHint')}
            checked={show_details}
            onChange={(value) => mutate({ show_details: value })}
          />
        </>
      )}
    </Stack>
  );
}

/** Onde religar o que foi negado: o app não pode pedir de novo. */
function deniedHint(): string {
  if (isIos()) return t('notifications.denied.ios');
  return t(isStandalone() ? 'notifications.denied.app' : 'notifications.denied.browser');
}

/** Configurações › "Notificações" (FE-158): este aparelho em cima, e embaixo o que vale em todos. */
export function NotificationSettings({
  state,
  publicKey,
}: {
  state: DeviceState;
  publicKey: string | null;
}) {
  const { turnOn, turnOff, isPending } = useNotificationSwitch(publicKey);
  const test = useSendTest();
  const [badge, setBadgeWanted] = useBadgePreference();
  const { user } = useSession();
  // Cada conta liga as suas (FE-174): com mais de uma, o interruptor diz de quem é.
  const several = (useDeviceAccounts().data ?? []).some(({ id }) => id !== user?.id);
  if (state === 'needs-install') {
    return (
      <Text size="sm">
        {t('notifications.needsInstall')}{' '}
        <Anchor component={Link} to="/configuracoes#app-no-celular" size="sm">
          {t('notifications.howToInstall')}
        </Anchor>
      </Text>
    );
  }
  const on = state === 'on';
  return (
    <Stack gap="lg">
      <Stack gap="sm" align="flex-start">
        <Option
          label={
            several && user
              ? t('notifications.thisDeviceOf', { name: firstName(user.display_name) })
              : t('notifications.thisDevice')
          }
          hint={state === 'denied' ? deniedHint() : undefined}
          checked={on}
          disabled={state === 'denied' || isPending}
          onChange={(value) => (value ? turnOn() : turnOff())}
        />
        {on && isBadgeSupported() && (
          <Option
            label={t('notifications.badge')}
            hint={t('notifications.badgeHint')}
            checked={badge}
            onChange={setBadgeWanted}
          />
        )}
        {on && (
          <Button
            variant="default"
            size="xs"
            loading={test.isPending}
            onClick={() => test.mutate()}
          >
            {t('notifications.test')}
          </Button>
        )}
      </Stack>
      {on && (
        <section aria-labelledby="notification-preferences" className={classes.everywhere}>
          <h3 id="notification-preferences" className={classes.title}>
            {t('notifications.everywhere')}
          </h3>
          <Preferences />
        </section>
      )}
    </Stack>
  );
}
