import { Button, Stack, Text } from '@mantine/core';
import {
  IconDotsCircleHorizontal,
  IconDownload,
  IconShare2,
  IconSquarePlus,
  IconToggleRightFilled,
} from '@tabler/icons-react';
import { CopyField } from '@/features/agents/components/CopyField';
import { t } from '@/i18n/pt-BR';
import { isIos, promptInstall, useInstall } from '@/lib/install';
import { SaveOffline } from './SaveOffline';
import classes from './InstallApp.module.css';

/** Os nomes são os do iPhone em português; conferidos no manual da Apple em dezembro de 2026. */
const IOS_STEPS = [
  { key: 'share', icon: IconShare2 },
  { key: 'add', icon: IconSquarePlus },
  { key: 'webApp', icon: IconToggleRightFilled },
] as const;

function IosSteps() {
  return (
    <Stack gap="md">
      {/* O Safari deixa de ler como lista um `<ol>` com `list-style: none`. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol className={classes.steps} role="list">
        {IOS_STEPS.map(({ key, icon: Icon }) => (
          <li key={key}>
            <Icon size={24} stroke={1.6} aria-hidden="true" className={classes.icon} />
            <Text size="sm">{t(`install.ios.${key}`)}</Text>
          </li>
        ))}
      </ol>
      <Text size="sm" c="dimmed">
        <IconDotsCircleHorizontal
          size={16}
          stroke={1.6}
          aria-hidden="true"
          className={classes.inline}
        />{' '}
        {t('install.ios.missing')}
      </Text>
      <Text size="sm" c="dimmed">
        {t('install.ios.login')}
      </Text>
    </Stack>
  );
}

/** Configurações › "App no celular" (FE-154): o caminho para ter o ícone, conforme o aparelho. */
export function InstallApp() {
  const state = useInstall();
  switch (state) {
    case 'installed':
      return (
        <Stack gap={4}>
          <Text>{t('install.installed')}</Text>
          <Text size="sm" c="dimmed">
            {t('install.version', { version: import.meta.env.APP_VERSION.slice(0, 7) })}
          </Text>
          <SaveOffline />
        </Stack>
      );
    case 'added':
      return <Text>{t('install.added')}</Text>;
    case 'promptable':
      return (
        <Button
          leftSection={<IconDownload size={16} stroke={1.6} aria-hidden="true" />}
          onClick={() => void promptInstall()}
        >
          {t('install.action')}
        </Button>
      );
    case 'ios':
      return <IosSteps />;
    case 'in-app-browser':
      return (
        <Stack gap="md">
          <Text size="sm">{t(isIos() ? 'install.inApp.ios' : 'install.inApp.android')}</Text>
          <CopyField label={t('install.inApp.address')} value={window.location.origin} />
        </Stack>
      );
    case 'unsupported':
      return <Text size="sm">{t('install.unsupported')}</Text>;
  }
}
