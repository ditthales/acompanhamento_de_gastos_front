import { Center, Loader } from '@mantine/core';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { safeNext, signInPath } from './next';
import { useSession } from './session';
import type { Role } from './types';

function SessionLoading() {
  return (
    <Center mih="100dvh" role="status" aria-live="polite">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}

/** Rotas logadas. Anônimo vai para `/entrar?next=<rota>`. */
export function RequireAuth() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'anonymous') {
    return <Navigate to={signInPath(location.pathname + location.search)} replace />;
  }
  return <Outlet />;
}

/** `/entrar` e `/cadastro`. Logado vai para o `next` (se for caminho interno) ou para `/`. */
export function RequireAnonymous() {
  const { status } = useSession();
  const [params] = useSearchParams();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'authenticated')
    return <Navigate to={safeNext(params.get('next')) ?? '/'} replace />;
  return <Outlet />;
}

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

/** `true` se o papel no workspace atual é pelo menos `role` (`owner > editor > viewer`). */
export function useCan(role: Role): boolean {
  const { role: current } = useSession();
  return current !== null && RANK[current] >= RANK[role];
}

/** Mostra `children` só para quem tem o papel. Não é guarda de rota: esconde botões de escrita. */
export function Can({ role, children }: { role: Role; children: ReactNode }) {
  return useCan(role) ? children : null;
}
