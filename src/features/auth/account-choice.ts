import { readPreference, writePreference } from '@/lib/storage';

/**
 * Que conta abrir, entre as que têm sessão neste navegador (FE-172, D-052). A da aba vale para ela até
 * fechar, então duas abas podem ficar em contas diferentes; a do aparelho, a última usada, vale para as
 * abas novas. Só o id fica gravado, nunca nome, e-mail ou token.
 */
const KEY = 'account';

/** Alguém saiu: o app não entra sozinho em outra conta, espera a pessoa escolher. */
export const NO_ACCOUNT = '';

/** `null`: ninguém escolheu ainda, e vale o login mais recente que o servidor conhece. */
export const chosenAccount = (): string | null =>
  readPreference<string>(KEY, 'tab') ?? readPreference<string>(KEY);

/** Outra aba entrou nesta conta, e esta vai junto. A do aparelho quem grava é a outra. */
export const adoptInTab = (userId: string): void => writePreference(KEY, userId, 'tab');

export function rememberAccount(userId: string): void {
  writePreference(KEY, userId, 'tab');
  writePreference(KEY, userId);
}

/** Saiu desta conta. A última usada no aparelho só muda se era ela: outra aba pode estar em outra. */
export function forgetAccount(userId: string | null): void {
  writePreference(KEY, NO_ACCOUNT, 'tab');
  const device = readPreference<string>(KEY);
  if (userId === null || device === null || device === userId) writePreference(KEY, NO_ACCOUNT);
}
