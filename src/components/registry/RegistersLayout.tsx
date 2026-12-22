import { Stack, Tabs } from '@mantine/core';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { t, type MessageKey } from '@/i18n/pt-BR';

const TABS: { path: string; label: MessageKey }[] = [
  { path: '/cadastros/contas', label: 'registry.tabs.accounts' },
  { path: '/cadastros/categorias', label: 'registry.tabs.categories' },
  { path: '/cadastros/orcamentos', label: 'registry.tabs.budgets' },
  { path: '/cadastros/divisao', label: 'registry.tabs.splitRules' },
  { path: '/cadastros/recorrentes', label: 'registry.tabs.recurring' },
];

/** `/cadastros/*`: abas entre as telas de cadastro (FE-020 a FE-024, FE-090) e a tela da aba. */
export function RegistersLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const current = TABS.find((tab) => pathname.startsWith(tab.path))?.path ?? null;
  return (
    <Stack gap="lg">
      <Tabs
        value={current}
        onChange={(value) => value && void navigate(value)}
        aria-label={t('registry.nav')}
      >
        <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }}>
          {TABS.map((tab) => (
            <Tabs.Tab key={tab.path} value={tab.path}>
              {t(tab.label)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>
      <Outlet />
    </Stack>
  );
}
