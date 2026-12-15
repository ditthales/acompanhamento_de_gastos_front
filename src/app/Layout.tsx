import { AppShell, Title } from '@mantine/core';
import { Outlet } from 'react-router';
import { t } from '@/i18n/pt-BR';

/** Moldura do app. O menu e o seletor de ciclo chegam no FE-004. */
export function Layout() {
  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header px="md" style={{ display: 'flex', alignItems: 'center' }}>
        <Title order={1} size="h4">
          {t('app.name')}
        </Title>
      </AppShell.Header>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
