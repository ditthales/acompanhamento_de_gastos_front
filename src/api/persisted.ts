import type { Query } from '@tanstack/react-query';

/** Mais velho que isto, o que está guardado no aparelho não aparece (FE-156). */
export const SAVED_MAX_AGE_MS = 7 * 24 * 3_600_000;

/** O que pode ficar guardado, pelo nome que vem depois de `['ws', ws]`. */
const SAVED_VIEWS = new Set<unknown>([
  'cycles',
  'budgets',
  'goals',
  'prepaid-cards',
  'transactions',
  'accounts',
  'categories',
  'people',
  'split-rules',
  'installment-plans',
  'installments',
  'recurring-templates',
  'settlements',
]);
/** Respostas a uma pergunta de momento, dentro das de cima. */
const MOMENTARY = new Set<unknown>(['preview', 'deletion-preview', 'close-preview']);

/**
 * Esta consulta pode ficar guardada no aparelho (FE-156)? É uma lista do que entra: chave nova fica de
 * fora até alguém decidir, e `persisted.test.ts` cobra a decisão. Agentes, membros, convites, histórico e
 * resultado de busca nunca entram.
 */
export function canSave(key: readonly unknown[]): boolean {
  if (key[0] === 'debts' || key[0] === 'workspaces') return true;
  if (key[0] !== 'ws') return false;
  if (key.length === 2) return true;
  if (!SAVED_VIEWS.has(key[2]) || key.some((part) => MOMENTARY.has(part))) return false;
  return !key.some((part) => typeof part === 'object' && part !== null && 'search' in part);
}

export const shouldSave = ({ queryKey, state }: Query): boolean =>
  state.data !== undefined &&
  Date.now() - state.dataUpdatedAt < SAVED_MAX_AGE_MS &&
  canSave(queryKey);
