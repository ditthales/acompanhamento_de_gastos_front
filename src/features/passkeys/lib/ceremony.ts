/** A biblioteca mantém o nome do erro do navegador, que nem sempre é um `Error`. */
const nameOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'name' in error ? error.name : undefined;

/**
 * A janela do sistema fechou sem uma escolha: a pessoa cancelou, o tempo passou ou outra tomou o lugar. Os
 * navegadores não dizem qual, de propósito, e nenhuma delas é um erro.
 */
export const wasDismissed = (error: unknown): boolean =>
  nameOf(error) === 'NotAllowedError' || nameOf(error) === 'AbortError';

/** Este aparelho já tem uma chave desta conta. */
export const alreadyHere = (error: unknown): boolean => nameOf(error) === 'InvalidStateError';
