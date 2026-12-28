import { Center, Loader } from '@mantine/core';
import { useContext, useMemo, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useOutletContext, useSearchParams } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { useSavedData } from '@/features/offline/SavedData';
import { ConsultingContext, useConsulting } from '@/features/offline/consulting';
import { AppBadge } from '@/features/notifications/components/AppBadge';
import { NotificationSync } from '@/features/notifications/components/NotificationSync';
import { OutboxSync } from '@/features/transactions/components/OutboxSync';
import { useStandalone } from '@/lib/standalone';
import { useOffline } from '@/lib/useOffline';
import { AccountBoundary } from './AccountBoundary';
import { ServerDownBanner, ServerUnavailable } from './components/ServerUnavailable';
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

/**
 * Rotas logadas. Anônimo vai para `/entrar?next=<rota>`. Depois de Sair (FE-012) vai para
 * `/entrar` sem `next`: quem entrar depois começa do início, não na tela do usuário anterior.
 * Servidor fora do ar não redireciona (FE-103): a URL fica, e a tela abre quando ele voltar.
 */
export function RequireAuth() {
  const { status, signedOutBy, serverDown, user } = useSession();
  const location = useLocation();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'unavailable') return <ServerUnavailable />;
  return (
    <AccountBoundary>
      {status === 'anonymous' ? (
        <Navigate
          to={
            signedOutBy === 'logout' ? '/entrar' : signInPath(location.pathname + location.search)
          }
          replace
        />
      ) : (
        // Trocar de conta (FE-172) monta tudo de novo: nada do que uma tela guardou passa de uma para a outra.
        <SignedIn key={user?.id} serverDown={serverDown ?? false} />
      )}
    </AccountBoundary>
  );
}

function SignedIn({ serverDown }: { serverDown: boolean }) {
  const offline = useOffline();
  const installed = useStandalone();
  const ready = useSavedData();
  // No navegador nada fica guardado, então a falta de internet só aparece quando a sessão vence.
  const disconnected = serverDown || (installed && offline);
  const consulting = useConsulting(installed && disconnected);
  if (!ready) return <SessionLoading />;
  return (
    <ConsultingContext value={consulting}>
      <OutboxSync />
      <NotificationSync />
      <AppBadge />
      {disconnected && <ServerDownBanner consulting={consulting} />}
      <Outlet />
    </ConsultingContext>
  );
}

/** O que `RequireAnonymous` passa às telas de `/entrar` e `/cadastro` pelo `<Outlet context>`. */
export interface AnonymousOutletContext {
  /**
   * Destino depois que a sessão começar, no lugar do `next`. O cadastro (FE-010) usa para cair em
   * `/bem-vindo`. Chamar dentro de `flushSync`, antes do `login()`, para o guarda já ver o destino
   * quando a sessão mudar.
   */
  setAfterAuth(path: string | null): void;
  /** Alguém entrou por esta tela. Só faz falta ao adicionar a conta que já estava aberta (FE-173). */
  signedIn(): void;
}

/**
 * `/entrar` e `/cadastro`. Logado vai para o destino que a tela pediu (`setAfterAuth`), senão para
 * o `next`, senão para `/`. Os dois só valem se forem caminho interno. Com `?adicionar=1`, quem está logado
 * fica: vai entrar com outra conta, e a de agora continua (FE-173).
 */
export function RequireAnonymous() {
  const { status, user } = useSession();
  const [params] = useSearchParams();
  const [afterAuth, setAfterAuth] = useState<string | null>(null);
  /** Quem estava logado quando a tela abriu. `undefined`: a sessão ainda não abriu. */
  const [before, setBefore] = useState<string | null>();
  if (before === undefined && status !== 'loading') setBefore(user?.id ?? null);
  const context = useMemo<AnonymousOutletContext>(
    () => ({ setAfterAuth, signedIn: () => setBefore(null) }),
    [],
  );
  if (status === 'loading') return <SessionLoading />;
  if (status === 'unavailable') return <ServerUnavailable />;
  const adding = params.get('adicionar') === '1' && before !== null && before === user?.id;
  if (status === 'authenticated' && !adding) {
    const to = safeNext(afterAuth) ?? safeNext(params.get('next')) ?? '/';
    return <Navigate to={to} replace />;
  }
  return <Outlet context={context} />;
}

/** Contexto de `RequireAnonymous`, ou `null` fora dele (testes de componente isolado). */
export function useAnonymousOutlet(): AnonymousOutletContext | null {
  return useOutletContext<AnonymousOutletContext | undefined>() ?? null;
}

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

/**
 * `true` se o papel no workspace atual é pelo menos `role` (`owner > editor > viewer`). Num espaço
 * arquivado ninguém escreve (FE-140): só `viewer` passa, a não ser com `evenArchived`, para o que o
 * dono continua podendo ver (histórico, exportar). Sem conexão, no app instalado, também só se consulta
 * (FE-156), a não ser com `evenOffline`.
 */
export function useCan(role: Role, { evenArchived = false, evenOffline = false } = {}): boolean {
  const { role: current, archived } = useSession();
  const consulting = useContext(ConsultingContext);
  if (current === null) return false;
  const onlyReads = (archived && !evenArchived) || (consulting && !evenArchived && !evenOffline);
  const level = onlyReads ? RANK.viewer : RANK[current];
  return level >= RANK[role];
}

/** Mostra `children` só para quem tem o papel. Não é guarda de rota: esconde botões de escrita. */
export function Can({
  role,
  evenArchived,
  evenOffline,
  children,
}: {
  role: Role;
  evenArchived?: boolean;
  evenOffline?: boolean;
  children: ReactNode;
}) {
  return useCan(role, { evenArchived, evenOffline }) ? children : null;
}
