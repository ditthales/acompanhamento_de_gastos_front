import { AppShell, Button, Text, Title } from '@mantine/core';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { PullToRefresh } from '@/components/PullToRefresh';
import { useRefresh } from '@/features/auth/hooks/useRefresh';
import { VerifyEmailBanner } from '@/features/auth/components/VerifyEmailBanner';
import classes from '@/features/debts/components/Debts.module.css';
import { t } from '@/i18n/pt-BR';
import { withSafeTop } from './safe-area';
import { UserMenu } from './UserMenu';

/**
 * App reduzido de quem só vê o que deve (FE-143, D-039): sem ciclos, cadastros nem reservas. O espaço
 * próprio, ainda vazio, espera em "Organizar as minhas finanças". Os outros endereços do app levam à
 * conta; das configurações, fica o que é da pessoa.
 */
export function DebtsOnlyLayout() {
  const refresher = useRefresh();
  const pathname = useLocation().pathname.replace(/\/$/, '');
  const inDebts = pathname === '/o-que-devo' || pathname.startsWith('/o-que-devo/');
  if (!inDebts && pathname !== '/configuracoes') return <Navigate to="/o-que-devo" replace />;
  return (
    <AppShell header={{ height: withSafeTop(56) }} padding="md">
      <AppShell.Header>
        <div className={`${classes.header} ${classes.frame}`}>
          <Link to="/o-que-devo" className={classes.home}>
            <Text fw={700} inherit>
              {t('app.name')}
            </Text>
          </Link>
          <UserMenu onRefresh={refresher.refresh} />
        </div>
      </AppShell.Header>
      <AppShell.Main>
        <PullToRefresh {...refresher} />
        <div className={classes.frame}>
          <VerifyEmailBanner />
          <Outlet />
          {inDebts && (
            <section className={classes.start}>
              <div>
                <Title order={2} size="h5">
                  {t('debts.start.title')}
                </Title>
                <Text size="sm" c="dimmed">
                  {t('debts.start.body')}
                </Text>
              </div>
              <Button component={Link} to="/bem-vindo" variant="default">
                {t('debts.start.action')}
              </Button>
            </section>
          )}
        </div>
      </AppShell.Main>
    </AppShell>
  );
}
