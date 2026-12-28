import {
  AppShell,
  Button,
  Group,
  Menu,
  NavLink,
  Text,
  Title,
  UnstyledButton,
  VisuallyHidden,
} from '@mantine/core';
import {
  IconCalendarDollar,
  IconCalendarEvent,
  IconChartBar,
  IconCoins,
  IconDots,
  IconFolders,
  IconLayoutDashboard,
  IconPigMoney,
  IconPlus,
  IconReceipt,
  IconRefresh,
  IconSettings,
  IconUsers,
  IconWallet,
  type Icon,
} from '@tabler/icons-react';
import { useState } from 'react';
import {
  Link,
  Outlet,
  useLocation,
  useMatch,
  useNavigate,
  useNavigation,
  useSearchParams,
} from 'react-router';
import { VerifyEmailBanner } from '@/features/auth/components/VerifyEmailBanner';
import { Can } from '@/features/auth/guards';
import { isApiError } from '@/api/errors';
import { useCycle } from '@/features/cycles/api';
import { CycleSelector } from '@/features/cycles/CycleSelector';
import { NewCycleDialog } from '@/features/cycles/components/NewCycleDialog';
import { useDebts, useDebtsOnly } from '@/features/debts/hooks/useDebts';
import { DemoBanner } from '@/features/demo/DemoBanner';
import { GoalFormPanel } from '@/features/goals/components/GoalFormPanel';
import { MovementDialog } from '@/features/goals/components/MovementDialog';
import { PrepaidActionDialog } from '@/features/prepaid/components/PrepaidActionDialog';
import { PrepaidFormPanel } from '@/features/prepaid/components/PrepaidFormPanel';
import { InstallmentPlanDialog } from '@/features/installments/components/InstallmentPlanDialog';
import { RecurringDialog } from '@/features/recurring/components/RecurringDialog';
import { SelectedCycleProvider } from '@/features/cycles/selected-cycle';
import { isSavingEnabled } from '@/features/offline/storage';
import { KeepFormData } from '@/features/transactions/components/OutboxSync';
import { SearchTrigger } from '@/features/transactions/components/SearchTrigger';
import {
  NEW_TRANSACTION_DIALOG,
  TransactionDialog,
} from '@/features/transactions/components/TransactionDialog';
import { AgreementDialog } from '@/features/settlements/components/AgreementDialog';
import { SettlementDialog } from '@/features/settlements/components/SettlementDialog';
import { useSession } from '@/features/auth/session';
import { useWorkspace } from '@/features/workspace/api';
import { ArchivedBanner } from '@/features/workspace/components/ArchivedBanner';
import { PointOfViewNote } from '@/features/workspace/components/PointOfViewNote';
import {
  useShowsSwitcher,
  WorkspaceSwitcher,
} from '@/features/workspace/components/WorkspaceSwitcher';
import { t, type MessageKey } from '@/i18n/pt-BR';
import { PullToRefresh } from '@/components/PullToRefresh';
import { useRefresh } from '@/features/auth/hooks/useRefresh';
import { DebtsOnlyLayout } from './DebtsOnlyLayout';
import classes from './Layout.module.css';
import { RouteFallback } from './pages';
import { withSafeTop } from './safe-area';
import { UserMenu } from './UserMenu';

interface NavItem {
  label: MessageKey;
  to: string;
  active: boolean;
  icon: Icon;
}

/**
 * Moldura do app (FE-004): menu (barra lateral no computador, barra inferior no celular),
 * cabeçalho com o seletor de ciclo e o botão "+ Lançamento".
 *
 * `key`: outro espaço é outra moldura (FE-140). O ciclo lembrado, os diálogos e os dados que ficam na
 * tela durante uma busca começam do zero, sem nada do espaço anterior. Quem só vê o que deve tem uma
 * moldura própria (FE-143).
 */
export function Layout() {
  const { workspaceId } = useSession();
  const debtsOnly = useDebtsOnly();
  const emptyWorkspace = useWorkspace().data?.cycles_count === 0;
  const { pathname } = useLocation();
  const inBoth = isUnder(pathname, '/o-que-devo') || pathname === '/configuracoes';
  // Só espera quando pode mesmo ser o app reduzido: o menu inteiro não pisca antes dele.
  if (debtsOnly === undefined && (emptyWorkspace || inBoth)) return <RouteFallback />;
  if (debtsOnly) return <DebtsOnlyLayout />;
  return <WorkspaceLayout key={workspaceId} />;
}

function WorkspaceLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const refresher = useRefresh();
  /** Chunk da próxima tela a caminho (#42): barra fina no topo do cabeçalho. */
  const loadingRoute = useNavigation().state === 'loading';
  const cycleMatch = useMatch('/ciclos/:cycleId/*');
  const urlCycleId = cycleMatch?.params.cycleId ?? null;
  const subPath = cycleMatch?.params['*'] ?? '';
  const workspace = useWorkspace();
  const showsSwitcher = useShowsSwitcher();

  // O último ciclo aberto pela URL continua selecionado nas telas sem ciclo (Prestações…).
  const [remembered, setRemembered] = useState<string | null>(null);
  if (urlCycleId && urlCycleId !== remembered) setRemembered(urlCycleId);
  const selectedId = urlCycleId ?? remembered ?? workspace.data?.open_cycle_id ?? null;
  const selected = useCycle(selectedId);
  // O ciclo lembrado foi excluído (FE-139): volta para o atual.
  const gone = isApiError(selected.error) && selected.error.status === 404;
  if (gone && !urlCycleId && remembered) setRemembered(null);
  const cycle = gone ? undefined : selected.data;
  const readOnly = cycle?.status === 'closed';
  const [, setParams] = useSearchParams();
  /** Dá para lançar sem conexão (FE-157). */
  const saves = isSavingEnabled();
  const openEntry = () =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('dialog', NEW_TRANSACTION_DIALOG);
      return next;
    });

  /** Trocar de ciclo mantém a sub-tela (painel ou lançamentos). */
  const selectCycle = (id: string) => {
    const sub = urlCycleId && subPath ? `/${subPath}` : '';
    void navigate(`/ciclos/${encodeURIComponent(id)}${sub}`);
  };

  const cycleBase = selectedId ? `/ciclos/${encodeURIComponent(selectedId)}` : null;
  const inCycle = urlCycleId !== null;
  const nav = {
    dashboard: {
      label: 'nav.dashboard',
      icon: IconLayoutDashboard,
      to: cycleBase ?? '/',
      active: inCycle && subPath === '',
    },
    transactions: {
      label: 'nav.transactions',
      icon: IconReceipt,
      to: cycleBase ? `${cycleBase}/lancamentos` : '/ciclos',
      active: inCycle && subPath.startsWith('lancamentos'),
    },
    installments: {
      label: 'nav.installments',
      icon: IconCalendarDollar,
      to: '/prestacoes',
      active: isUnder(pathname, '/prestacoes'),
    },
    people: {
      label: 'nav.people',
      icon: IconUsers,
      to: '/pessoas',
      active: isUnder(pathname, '/pessoas'),
    },
    goals: {
      label: 'nav.goals',
      icon: IconPigMoney,
      to: '/reservas',
      active: isUnder(pathname, '/reservas'),
    },
    prepaid: {
      label: 'nav.prepaid',
      icon: IconWallet,
      to: '/pre-pagos',
      active: isUnder(pathname, '/pre-pagos'),
    },
    cycles: {
      label: 'nav.cycles',
      icon: IconCalendarEvent,
      to: '/ciclos',
      active: pathname.replace(/\/$/, '') === '/ciclos',
    },
    compare: {
      label: 'nav.compare',
      icon: IconChartBar,
      to: '/comparar',
      active: isUnder(pathname, '/comparar'),
    },
    registers: {
      label: 'nav.registers',
      icon: IconFolders,
      to: '/cadastros/contas',
      active: isUnder(pathname, '/cadastros'),
    },
    settings: {
      label: 'nav.settings',
      icon: IconSettings,
      to: '/configuracoes',
      active: isUnder(pathname, '/configuracoes'),
    },
  } satisfies Record<string, NavItem>;
  const debts: NavItem[] =
    (useDebts().data?.length ?? 0) > 0
      ? [
          {
            label: 'nav.debts',
            icon: IconCoins,
            to: '/o-que-devo',
            active: isUnder(pathname, '/o-que-devo'),
          },
        ]
      : [];
  const all: NavItem[] = (Object.values(nav) as NavItem[]).flatMap((item) =>
    item === nav.people ? [item, ...debts] : [item],
  );
  const bottom = [nav.dashboard, nav.transactions, nav.installments, nav.people];
  const more = [
    ...debts,
    nav.goals,
    nav.prepaid,
    nav.cycles,
    nav.compare,
    nav.registers,
    nav.settings,
  ];

  return (
    <SelectedCycleProvider value={{ cycleId: selectedId, cycle, readOnly }}>
      <AppShell
        // Abaixo de `md`, o espaço ganha uma linha própria em cima do ciclo.
        header={{
          height: showsSwitcher ? { base: withSafeTop(96), md: withSafeTop(56) } : withSafeTop(56),
        }}
        navbar={{
          width: 'calc(220px + var(--safe-left))',
          breakpoint: 'sm',
          collapsed: { mobile: true },
        }}
        footer={{ height: { base: 60, sm: 0 } }}
        padding="md"
      >
        <AppShell.Header>
          {loadingRoute && <span className={classes.routeProgress} aria-hidden="true" />}
          <div className={classes.header} data-switcher={showsSwitcher || undefined}>
            {showsSwitcher ? (
              <div className={classes.workspace}>
                <VisuallyHidden component="h1">{t('app.name')}</VisuallyHidden>
                <WorkspaceSwitcher />
              </div>
            ) : (
              <Title order={1} size="h4" visibleFrom="md" mr="xs">
                {t('app.name')}
              </Title>
            )}
            <CycleSelector selectedId={selectedId} onSelect={selectCycle} />
            <Group wrap="nowrap" className={classes.headerEnd}>
              <Can role="editor" evenOffline={saves}>
                <Button
                  aria-label={t('quickEntry.label')}
                  disabled={!cycle || readOnly}
                  onClick={openEntry}
                  px={{ base: 'xs', sm: 'md' }}
                  style={{ flexShrink: 0 }}
                >
                  <IconPlus size={18} aria-hidden="true" />
                  <Text span inherit visibleFrom="sm" ml={6}>
                    {t('quickEntry.action')}
                  </Text>
                </Button>
              </Can>
              <SearchTrigger />
              <UserMenu />
            </Group>
          </div>
        </AppShell.Header>

        <AppShell.Navbar visibleFrom="sm" component="nav" aria-label={t('nav.main')}>
          {all.map((item) => (
            <NavLink
              key={item.label}
              component={Link}
              to={item.to}
              label={t(item.label)}
              leftSection={<item.icon size={18} stroke={1.6} aria-hidden="true" />}
              active={item.active}
              aria-current={item.active ? 'page' : undefined}
            />
          ))}
        </AppShell.Navbar>

        <AppShell.Main aria-busy={loadingRoute || undefined}>
          <PullToRefresh {...refresher} />
          <DemoBanner />
          <ArchivedBanner />
          <VerifyEmailBanner />
          <PointOfViewNote />
          <Outlet />
        </AppShell.Main>

        <AppShell.Footer hiddenFrom="sm" component="nav" aria-label={t('nav.bottom')}>
          <Group h="100%" gap={0} grow wrap="nowrap">
            {bottom.map((item) => (
              <UnstyledButton
                key={item.label}
                component={Link}
                to={item.to}
                className={classes.bottomLink}
                data-active={item.active || undefined}
                aria-current={item.active ? 'page' : undefined}
              >
                <item.icon size={20} stroke={1.6} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </UnstyledButton>
            ))}
            <Menu position="top-end" withinPortal>
              <Menu.Target>
                <UnstyledButton
                  className={classes.bottomLink}
                  data-active={more.some((i) => i.active) || undefined}
                >
                  <IconDots size={20} stroke={1.6} aria-hidden="true" />
                  <span>{t('nav.more')}</span>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<IconRefresh size={16} stroke={1.6} aria-hidden="true" />}
                  onClick={() => void refresher.refresh()}
                >
                  {t('refresh.action')}
                </Menu.Item>
                <Menu.Divider />
                {more.map((item) => (
                  <Menu.Item
                    key={item.label}
                    component={Link}
                    to={item.to}
                    leftSection={<item.icon size={16} stroke={1.6} aria-hidden="true" />}
                  >
                    {t(item.label)}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </AppShell.Footer>
      </AppShell>

      {/* "Novo ciclo" (FE-031), aberto de qualquer tela por `?dialog=novo-ciclo`. */}
      <Can role="editor">
        <NewCycleDialog />
      </Can>

      {/* Lançamento rápido (FE-051), aberto de qualquer tela por `?dialog=lancamento`. */}
      <Can role="editor" evenOffline={saves}>
        <TransactionDialog />
        {saves && <KeepFormData />}
      </Can>

      {/* Compra parcelada (FE-061), aberta de qualquer tela por `?dialog=parcelado`. */}
      <Can role="editor">
        <InstallmentPlanDialog />
      </Can>

      {/* Item recorrente (FE-129), do "É recorrente?" do lançamento, por `?dialog=recorrente`. */}
      <Can role="editor">
        <RecurringDialog />
      </Can>

      {/* Registrar acerto (FE-071), aberto do checklist, do painel e do extrato por `?dialog=acerto`. */}
      <Can role="editor">
        <SettlementDialog />
      </Can>

      {/* Combinar valor (FE-083), aberto do cartão da pessoa no painel por `?dialog=combinar`. */}
      <Can role="editor">
        <AgreementDialog />
      </Can>

      {/* Criar ou editar reserva (FE-093), por `?dialog=nova-reserva` ou `editar-reserva&goal=`. */}
      <Can role="editor">
        <GoalFormPanel />
      </Can>

      {/* Aportar e retirar (FE-094), da página da reserva e do checklist, por `?dialog=reserva`. */}
      <Can role="editor">
        <MovementDialog />
      </Can>

      {/* Criar ou editar cartão pré-pago (FE-165), por `?dialog=novo-pre-pago` ou `editar-pre-pago&card=`. */}
      <Can role="editor">
        <PrepaidFormPanel />
      </Can>

      {/* Gastei, recarga e conferir saldo (FE-166), por `?dialog=gastei`, `recarga` ou `conferir-saldo&card=`. */}
      <Can role="editor">
        <PrepaidActionDialog />
      </Can>
    </SelectedCycleProvider>
  );
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
