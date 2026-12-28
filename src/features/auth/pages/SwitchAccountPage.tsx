import { Center, Loader } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { safeNext, signInPath } from '../next';
import type { SignInNotice } from '../schemas';
import { useSession } from '../session';
import { addAccountPath, type SwitchAccountState } from '../switch-account';

/**
 * `/trocar-conta/:userId?next=` (FE-173): abre outra conta deste aparelho nesta aba e segue para `next`.
 * Fora do `Layout` e dos guardas: as telas de uma conta já saíram quando a outra entra, e também se chega
 * aqui sem conta aberta, por `/entrar`.
 */
export function SwitchAccountPage() {
  const { userId = '' } = useParams();
  const [params] = useSearchParams();
  const state = useLocation().state as SwitchAccountState | null;
  const navigate = useNavigate();
  const { status, user, switchAccount } = useSession();
  const next = safeNext(params.get('next')) ?? '/';
  const isOpen = status === 'authenticated' && user?.id === userId;
  const booting = status === 'loading';
  const signedIn = status === 'authenticated';
  /** Uma tentativa por conta, mesmo com o efeito rodando de novo quando a sessão muda. */
  const tried = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen || booting || tried.current === userId) return;
    tried.current = userId;
    switchAccount(userId).catch((error: unknown) => {
      const signedOut = isApiError(error) && error.status === 401;
      if (signedOut && signedIn && state?.fromNotification) {
        // Quem está usando o app não pediu para entrar na outra conta: só fica sabendo.
        toast.error(t('accountsHere.gone'));
        return navigate('/', { replace: true });
      }
      if (signedOut) {
        const to = signedIn ? addAccountPath('/entrar', next) : signInPath(next);
        const notice: SignInNotice = { email: state?.email, again: state?.name ?? '' };
        return navigate(to, { replace: true, state: notice });
      }
      toast.error(
        state?.name
          ? t('accountsHere.failed', { name: state.name, reason: errorMessage(error) })
          : errorMessage(error),
      );
      const back = signedIn ? (safeNext(state?.from) ?? '/') : '/entrar';
      return navigate(back, { replace: true });
    });
  }, [isOpen, booting, signedIn, userId, switchAccount, navigate, next, state]);

  if (isOpen) return <Navigate to={next} replace />;
  return (
    <Center mih="100dvh" role="status" aria-live="polite">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}
