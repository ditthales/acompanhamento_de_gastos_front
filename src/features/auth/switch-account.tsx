import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useGuardedNavigate } from '@/components/useGuardedNavigate';
import { t } from '@/i18n/pt-BR';
import type { DeviceAccount } from './types';

/** O backend aceita até 5 contas por navegador (D-050). */
export const MAX_ACCOUNTS = 5;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const withParams = (path: string, params: Record<string, string>) => {
  const search = new URLSearchParams(params).toString();
  return search ? `${path}?${search}` : path;
};
const nextParam = (next: string) => (next === '/' ? undefined : { next });

/** Endereço que abre outra conta deste aparelho e depois leva a `next` (padrão: o início dela). */
export const switchAccountPath = (userId: string, next = '/') =>
  withParams(`/trocar-conta/${encodeURIComponent(userId)}`, { ...nextParam(next) });

/** `/entrar` ou `/cadastro` com uma conta aberta, que continua logada (FE-173). */
export const addAccountPath = (path: '/entrar' | '/cadastro' = '/entrar', next = '/') =>
  withParams(path, { adicionar: '1', ...nextParam(next) });

/** O que `/trocar-conta` precisa saber se não conseguir trocar. */
export interface SwitchAccountState {
  /** A tela de onde a pessoa veio. */
  from?: string;
  /** Veio do toque num lembrete (FE-174). */
  fromNotification?: boolean;
  /** Preenchidos na tela de entrar, se a sessão dela acabou. */
  name?: string;
  email?: string;
}

/**
 * Abrir outra conta deste aparelho (FE-173). Como na troca de espaço, pergunta antes se há algo pela
 * metade, e troca numa rota própria, com as telas da conta atual já fora.
 */
export function useOpenAccount(): {
  open: (account: DeviceAccount) => void;
  confirmDialog: ReactNode;
} {
  const { pathname, search } = useLocation();
  const { go, confirmDialog } = useGuardedNavigate({
    title: t('accountsHere.unsaved.title'),
    message: t('accountsHere.unsaved.message'),
    confirmLabel: t('accountsHere.unsaved.confirm'),
    cancelLabel: t('accountsHere.unsaved.cancel'),
  });
  const open = ({ id, display_name, email }: DeviceAccount) =>
    go(switchAccountPath(id), {
      from: pathname + search,
      name: display_name,
      email,
    } satisfies SwitchAccountState);
  return { open, confirmDialog };
}
