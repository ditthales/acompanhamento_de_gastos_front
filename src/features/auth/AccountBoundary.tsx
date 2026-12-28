import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useSession } from './session';
import { switchAccountPath } from './switch-account';

/** `/ciclos/{id}?espaco={espaço}&conta={conta}`: o endereço de uma notificação (BE-213). */
const ACCOUNT_PARAM = 'conta';
const ACCOUNT_ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * O toque num lembrete chega com a conta no endereço (FE-174). Se não é a desta aba, troca antes, e o resto do
 * endereço, com o `espaco`, continua para `WorkspaceBoundary`. Vale também sem conta aberta: o aviso é de
 * alguém que continua logado aqui. No iPhone, a página já abre nesse endereço, sem o service worker.
 */
export function AccountBoundary({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const { pathname, search, hash } = useLocation();
  const params = new URLSearchParams(search);
  const wanted = params.get(ACCOUNT_PARAM);
  if (!wanted || !ACCOUNT_ID.test(wanted)) return children;
  params.delete(ACCOUNT_PARAM);
  const rest = params.size > 0 ? `?${params.toString()}` : '';
  const here = pathname + rest + hash;
  const isOpen = wanted === user?.id;
  return (
    <Navigate
      to={isOpen ? here : switchAccountPath(wanted, here)}
      state={isOpen ? undefined : { fromNotification: true }}
      replace
    />
  );
}
