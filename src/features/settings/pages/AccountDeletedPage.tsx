import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router';
import { AuthFrame, AuthLink } from '@/features/auth/components/AuthFrame';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';

/** O que `DeleteAccount` manda pelo estado da navegação. */
export interface AccountDeletedState {
  /** Último dia para desfazer (`YYYY-MM-DD`). */
  until: string;
  /** Conta excluída: a página só limpa a sessão se ela for dessa conta. */
  userId: string | null;
}

/**
 * `/conta-excluida` (FE-114): despedida, com o prazo. Ao aparecer, faz a limpeza do Sair; a tela que
 * excluiu a conta já saiu, então nada recria o cache. O estado fica no histórico do navegador: voltar
 * aqui depois de entrar com outra conta não a derruba. Sem ter excluído nada, vai para o início.
 */
export function AccountDeletedPage() {
  const state = useLocation().state as Partial<AccountDeletedState> | null;
  const { user, forget } = useSession();
  const deleted = Boolean(user && user.id === state?.userId);
  useEffect(() => {
    if (deleted) forget();
  }, [deleted, forget]);

  if (typeof state?.until !== 'string') return <Navigate to="/" replace />;
  return (
    <AuthFrame
      title={t('settings.deleted.title')}
      subtitle={t('settings.deleted.until', { date: formatDate(state.until) })}
      focusTitle
    >
      <AuthLink to="/entrar">{t('settings.deleted.signIn')}</AuthLink>
    </AuthFrame>
  );
}
