import { useEffect, useState } from 'react';
import { useHashSecret } from '@/lib/hash-secret';
import { readPreference, removePreference, writePreference } from '@/lib/storage';

const KEY = 'invitation';

interface StoredInvitation {
  token: string;
  /** A pessoa já escolheu aceitar, entrando ou criando a conta: ao voltar, aceita sozinho. */
  accepting: boolean;
}

const read = () => readPreference<StoredInvitation>(KEY, 'tab');

/**
 * O código de `/convite#token=…` (FE-142). Sai da barra de endereço e fica no `sessionStorage` desta
 * aba, para sobreviver a recarregar, ao login e ao cadastro. Some quando o convite é aceito.
 */
export function useInvitationToken() {
  const [fromLink] = useHashSecret('token');
  const [stored, setStored] = useState(read);
  const current: StoredInvitation | null =
    fromLink && fromLink !== stored?.token ? { token: fromLink, accepting: false } : stored;
  const token = current?.token ?? null;
  const accepting = current?.accepting ?? false;

  const save = (next: StoredInvitation) => {
    writePreference(KEY, next, 'tab');
    setStored(next);
  };

  // O link novo entra no lugar do que estava guardado.
  useEffect(() => {
    if (token) writePreference(KEY, { token, accepting } satisfies StoredInvitation, 'tab');
  }, [token, accepting]);

  return {
    token,
    accepting,
    /** Marca a escolha. Também regrava o código: sair da conta apaga o que é da aba. */
    keepAccepting: () => token && save({ token, accepting: true }),
    /** Não apaga da tela, só do navegador: ela ainda mostra o fim. */
    forget: () => removePreference(KEY, 'tab'),
  };
}

export type InvitationLink = ReturnType<typeof useInvitationToken>;
