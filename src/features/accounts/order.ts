import type { MessageKey } from '@/i18n/pt-BR';
import type { Account, AccountKind } from './types';

/** Grupos da lista (e do `AccountPicker`): Cartões, Contas, Empréstimos e Outros. */
export const ACCOUNT_GROUPS: { id: string; label: MessageKey; kinds: AccountKind[] }[] = [
  { id: 'cards', label: 'accounts.groups.cards', kinds: ['credit_card'] },
  { id: 'accounts', label: 'accounts.groups.accounts', kinds: ['checking', 'cash'] },
  { id: 'loans', label: 'accounts.groups.loans', kinds: ['loan'] },
  { id: 'other', label: 'accounts.groups.other', kinds: ['other'] },
];

/** Ordem do servidor (BE-030): `sort_order`, depois nome sem diferenciar maiúsculas. */
export function byAccountOrder(a: Account, b: Account): number {
  return (
    a.sort_order - b.sort_order ||
    a.name.toLocaleLowerCase('pt-BR').localeCompare(b.name.toLocaleLowerCase('pt-BR'), 'pt-BR')
  );
}

export interface SortOrderChange {
  id: string;
  sort_order: number;
}

/**
 * Novo `sort_order` depois de arrastar `activeId` para o lugar de `overId`. A ordem vale para todas
 * as contas ativas, porque é a dos blocos na tela de lançamentos (FE-050): as posições são
 * renumeradas de 1 a n e só as contas cuja posição mudou entram no resultado (um `PATCH` cada).
 * Com posições já distintas, isso é só o trecho entre a origem e o destino.
 */
export function reorderAccounts(
  accounts: Account[],
  activeId: string,
  overId: string,
): SortOrderChange[] {
  const list = accounts.filter((a) => a.archived_at === null).sort(byAccountOrder);
  const from = list.findIndex((a) => a.id === activeId);
  const to = list.findIndex((a) => a.id === overId);
  if (from < 0 || to < 0 || from === to) return [];
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved!);
  return list.flatMap((a, i) => (a.sort_order === i + 1 ? [] : [{ id: a.id, sort_order: i + 1 }]));
}

/** Aplica as mudanças de posição a uma lista (atualização otimista). */
export function applySortOrder(accounts: Account[], changes: SortOrderChange[]): Account[] {
  const next = new Map(changes.map((c) => [c.id, c.sort_order]));
  return accounts.map((a) => (next.has(a.id) ? { ...a, sort_order: next.get(a.id)! } : a));
}

/** Próxima posição livre: conta nova entra no fim da lista. */
export function nextSortOrder(accounts: Account[]): number {
  return accounts.reduce((max, a) => Math.max(max, a.sort_order), 0) + 1;
}
